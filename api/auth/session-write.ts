import type { redisStore } from '@hmcts/rpx-xui-node-lib';
import type { Request } from 'express';
import type { SessionData, Store } from 'express-session';
import { promisify } from 'node:util';
import type { SessionRoleUser } from './session-roles';

type RoleSession = SessionData & { csrfSecret?: string; passport?: { user?: SessionRoleUser } };
type RedisSessionStore = ReturnType<typeof redisStore.getStore>;
type WriteResult = 'saved' | 'ended' | 'changed';
type RoleSessionVersion = { subject?: string; accessToken?: string; rolesNeedRefresh?: boolean };
type SessionUpdate = (current: RoleSession) => RoleSession;
type ConditionalWrite = (id: string, expected: RoleSessionVersion, update: SessionUpdate) => Promise<WriteResult>;

const trackedSessions = new WeakMap<Request, { id: string; version: RoleSessionVersion }>();
const localWriters = new WeakMap<Store, ConditionalWrite>();

export function trackRoleSession(req: Request): void {
  const version = roleSessionVersion(req.session);
  if (!version) {
    return;
  }

  // The SDK can replace the token before starting UserInfo verification.
  trackedSessions.set(req, { id: req.sessionID, version });
  const store = req.sessionStore;
  if (!isRedisStore(store) && !localWriters.has(store)) {
    localWriters.set(store, guardLocalStore(store));
  }
}

export function createRoleSessionCheck(req: Request): () => Promise<boolean> {
  const { sessionID, sessionStore } = req;
  const expected = roleSessionVersion(req.session);

  return async () => !!expected && req.session?.id === sessionID
    && !sessionConflict(await readSession(sessionStore, sessionID), expected);
}

export async function saveCurrentRoleSession(req: Request, reuseOnly = false): Promise<WriteResult> {
  const store = req.sessionStore;
  const tracked = trackedSessions.get(req);
  const write = isRedisStore(store) ? writeRedisSession.bind(null, store) : localWriters.get(store);

  try {
    if (!tracked || !write) {
      throw new Error('Unable to save roles without the original session state');
    }
    const sessionId = tracked.id;
    if (req.sessionID !== sessionId || req.session?.id !== sessionId) {
      return 'ended';
    }

    let expected = tracked.version;
    const session = req.session as RoleSession;
    let result: WriteResult = 'changed';
    if (!reuseOnly) {
      let updated: RoleSession;
      result = await write(sessionId, expected, (current) => {
        updated = withUpdatedRoles(current, session);
        return updated;
      });
      if (result === 'saved') {
        session.csrfSecret = updated.csrfSecret;
      }
    }
    if (result === 'changed') {
      result = await reuseVerifiedRoles(req, sessionId, expected, write);
    }
    if (result !== 'saved') {
      return result;
    }

    // Record the reconciled session in Express and keep later saves conditional.
    expected = roleSessionVersion(req.session);
    let recordingSavedSession = true;
    const guardedStore: typeof store = Object.create(store);
    guardedStore.set = (id, data, callback) => {
      if (id !== sessionId) {
        return store.set(id, data, callback);
      }
      if (recordingSavedSession || !expected) {
        return callback();
      }
      void write(id, expected, () => data).then((outcome) => {
        if (outcome === 'saved') {
          expected = roleSessionVersion(data);
        }
        callback();
      }, callback);
    };
    req.sessionStore = guardedStore;
    await new Promise<void>((resolve, reject) => {
      req.session.save((error) => error ? reject(error) : resolve());
    });
    recordingSavedSession = false;
    return 'saved';
  } catch (error) {
    req.sessionStore = store;
    delete req.session;
    throw error;
  }
}

async function reuseVerifiedRoles(
  req: Request, id: string, expected: RoleSessionVersion, write: ConditionalWrite
): Promise<WriteResult> {
  let stored = await readSession(req.sessionStore, id);
  const verified = stored?.passport?.user;
  if (!verified?.userinfo?.sub || verified.userinfo.sub !== expected.subject) {
    return 'ended';
  }

  const session = req.session as RoleSession;
  const user = session?.passport?.user;
  if (req.sessionID !== id || req.session?.id !== id || !user?.tokenset?.accessToken
    || user.userinfo?.sub !== verified.userinfo.sub || user.tokenset.accessToken !== verified.tokenset?.accessToken
    || verified.rolesNeedRefresh || !Array.isArray(verified.userinfo.roles)
    || verified.userinfo.roles.some((role) => typeof role !== 'string')) {
    return 'changed';
  }

  // An in-flight request may already have issued a CSRF token for this session.
  if (!stored.csrfSecret && session.csrfSecret) {
    let updated: RoleSession;
    const result = await write(id, roleSessionVersion(stored), (current) => {
      updated = { ...current, csrfSecret: current.csrfSecret ?? session.csrfSecret };
      return updated;
    });
    if (result !== 'saved') {
      return result;
    }
    stored = updated;
  }

  // Keep the Passport user reference used by the refresh callback and protected router.
  Object.assign(user, stored.passport.user, { rolesNeedRefresh: stored.passport.user.rolesNeedRefresh });
  session.csrfSecret = stored.csrfSecret;
  return 'saved';
}

function readSession(store: Store, id: string): Promise<RoleSession | null | undefined> {
  return new Promise((resolve, reject) => {
    store.get(id, (error, data) => {
      if (error && error.code !== 'ENOENT') {
        reject(error);
      } else {
        resolve(data);
      }
    });
  });
}

function isRedisStore(store: Store): store is RedisSessionStore {
  return !!store && 'client' in store && 'prefix' in store && 'serializer' in store;
}

function roleSessionVersion(session: RoleSession | undefined): RoleSessionVersion | undefined {
  const user = session?.passport?.user;
  if (user) {
    return {
      subject: user.userinfo?.sub,
      accessToken: user.tokenset?.accessToken,
      rolesNeedRefresh: user.rolesNeedRefresh
    };
  }
}

function sessionConflict(current: RoleSession | null | undefined, expected: RoleSessionVersion): 'ended' | 'changed' | undefined {
  const user = current?.passport?.user;
  if (!user || user.userinfo?.sub !== expected.subject) {
    return 'ended';
  }
  if (user.tokenset?.accessToken !== expected.accessToken || user.rolesNeedRefresh !== expected.rolesNeedRefresh) {
    return 'changed';
  }
}

function withUpdatedRoles(current: RoleSession, verified: RoleSession): RoleSession {
  return {
    ...verified,
    ...current,
    cookie: verified.cookie,
    passport: { ...current.passport, user: verified.passport.user }
  };
}

// Compare and replace in one Redis operation so a concurrent deletion wins across app instances.
const replaceSession = `
  local current = redis.call('GET', KEYS[1])
  if not current then return -1 end
  if current ~= ARGV[1] then return 0 end
  redis.call('SET', KEYS[1], ARGV[2], 'KEEPTTL')
  return 1
`;

async function writeRedisSession(
  store: RedisSessionStore, id: string, expected: RoleSessionVersion, update: SessionUpdate
): Promise<WriteResult> {
  const key = store.prefix + id;
  for (let attempt = 0; attempt < 2; attempt++) {
    const previous = await store.client.get(key);
    if (previous === null) {
      return 'ended';
    }
    if (typeof previous !== 'string') {
      throw new Error('Session store returned invalid data');
    }
    const current: RoleSession = await store.serializer.parse(previous);
    const conflict = sessionConflict(current, expected);
    if (conflict) {
      return conflict;
    }
    const result = await store.client.eval(replaceSession, {
      keys: [key],
      arguments: [previous, store.serializer.stringify(update(current))]
    });
    if (result === 1) {
      return 'saved';
    }
    if (result === -1) {
      return 'ended';
    }
  }
  return 'changed';
}

// AO's local file store and the test memory store share mutations within one process.
function guardLocalStore(store: Store): ConditionalWrite {
  const set = promisify(store.set.bind(store));
  const destroy = promisify(store.destroy.bind(store));
  const mutations = new Map<string, Promise<unknown>>();

  async function mutate<T>(id: string, operation: () => Promise<T>): Promise<T> {
    const previous = mutations.get(id) ?? Promise.resolve();
    const current = previous.catch(() => undefined).then(operation);
    mutations.set(id, current);
    try {
      return await current;
    } finally {
      if (mutations.get(id) === current) {
        mutations.delete(id);
      }
    }
  }

  const complete = (operation: Promise<unknown>, callback?: (error?: unknown) => void) =>
    callback ? operation.then(() => callback(), callback) : operation;

  store.set = (id, data, callback) => complete(mutate(id, () => set(id, data)), callback);
  store.destroy = (id, callback) => complete(mutate(id, () => destroy(id)), callback);
  store.touch = (id, data, callback) => complete(mutate(id, async () => {
    const current = await readSession(store, id);
    if (current) {
      current.cookie = data.cookie;
      await set(id, current);
    }
  }), callback);

  return (id, expected, update) => mutate(id, async () => {
    const current = await readSession(store, id);
    const conflict = sessionConflict(current, expected);
    if (conflict) {
      return conflict;
    }
    await set(id, update(current));
    return 'saved';
  });
}
