import type { redisStore } from '@hmcts/rpx-xui-node-lib';
import type { Request } from 'express';
import type { SessionData, Store } from 'express-session';
import { promisify } from 'node:util';
import type { SessionRoleUser } from './session-roles';

type RoleSession = SessionData & { passport?: { user?: SessionRoleUser } };
type RedisSessionStore = ReturnType<typeof redisStore.getStore>;
type WriteResult = 'saved' | 'ended' | 'changed';
type RoleSessionVersion = { subject?: string; accessToken?: string; rolesNeedRefresh?: boolean };
type SessionUpdate = (current: RoleSession) => RoleSession;
type ConditionalWrite = (id: string, expected: RoleSessionVersion, update: SessionUpdate) => Promise<WriteResult>;

const sessionVersions = new WeakMap<Request, RoleSessionVersion>();
const localWriters = new WeakMap<Store, ConditionalWrite>();

export function trackRoleSession(req: Request): void {
  const version = roleSessionVersion(req.session);
  if (!version) {
    return;
  }

  // The SDK can replace the token before starting UserInfo verification.
  sessionVersions.set(req, version);
  const store = req.sessionStore;
  if (!isRedisStore(store) && !localWriters.has(store)) {
    localWriters.set(store, guardLocalStore(store));
  }
}

export async function saveCurrentRoleSession(req: Request): Promise<WriteResult> {
  const store = req.sessionStore;
  const sessionId = req.sessionID;
  let expected = sessionVersions.get(req);
  const write = isRedisStore(store) ? writeRedisSession.bind(null, store) : localWriters.get(store);
  let result: WriteResult;

  try {
    if (!expected || !write) {
      throw new Error('Unable to save roles without the original session state');
    }

    // Use Session.save so Express records the write and skips its automatic upsert.
    const guardedStore: typeof store = Object.create(store);
    guardedStore.set = (id, data, callback) => {
      if (id !== sessionId) {
        return store.set(id, data, callback);
      }
      if (!expected) {
        return callback();
      }
      const firstSave = result === undefined;
      void write(id, expected, (current) => firstSave ? withUpdatedRoles(current, data) : data).then((outcome) => {
        if (firstSave) {
          result = outcome;
        }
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
    return result;
  } catch (error) {
    delete req.session;
    throw error;
  } finally {
    // Keep guarding writes to this session if downstream middleware saves again.
    if (result !== 'saved') {
      req.sessionStore = store;
    }
  }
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
  if (result === -1) {
    return 'ended';
  }
  return result === 1 ? 'saved' : 'changed';
}

// AO's local file store and the test memory store share mutations within one process.
function guardLocalStore(store: Store): ConditionalWrite {
  const get = promisify(store.get.bind(store));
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

  async function read(id: string): Promise<RoleSession | null | undefined> {
    try {
      return await get(id);
    } catch (error) {
      if (error.code !== 'ENOENT') {
        throw error;
      }
    }
  }

  const complete = (operation: Promise<unknown>, callback?: (error?: unknown) => void) =>
    callback ? operation.then(() => callback(), callback) : operation;

  store.set = (id, data, callback) => complete(mutate(id, () => set(id, data)), callback);
  store.destroy = (id, callback) => complete(mutate(id, () => destroy(id)), callback);
  store.touch = (id, data, callback) => complete(mutate(id, async () => {
    const current = await read(id);
    if (current) {
      current.cookie = data.cookie;
      await set(id, current);
    }
  }), callback);

  return (id, expected, update) => mutate(id, async () => {
    const current = await read(id);
    const conflict = sessionConflict(current, expected);
    if (conflict) {
      return conflict;
    }
    await set(id, update(current));
    return 'saved';
  });
}
