import { AUTH, oidc } from '@hmcts/rpx-xui-node-lib';
import { Request, Response } from 'express';
import { addAbortListener } from 'node:events';
import { getConfigValue } from '../configuration';
import { SESSION_COOKIE_NAME } from '../configuration/constants';
import { COOKIE_ROLES } from '../configuration/references';
import { createRoleSessionCheck } from './session-write';

const ROLES_COOKIE_SESSION_CHECK_TIMEOUT_MS = 1000;
const IDAM_USERINFO_TIMEOUT_MS = 5000;

export interface SessionRoleUser {
  rolesNeedRefresh?: boolean;
  tokenset?: { accessToken?: string; refreshToken?: string; idToken?: string };
  userinfo: { roles: string[]; sub?: string };
}

export class OidcSignInRequiredError extends Error {
  constructor(message: string) {
    super(message);
    Object.setPrototypeOf(this, OidcSignInRequiredError.prototype);
  }
}

export function clearLocalSession(req: Request, res: Response): Promise<void> {
  res.set('Cache-Control', 'private, no-store');
  res.clearCookie(SESSION_COOKIE_NAME, { httpOnly: true });
  res.clearCookie(getConfigValue(COOKIE_ROLES), { httpOnly: true });

  return new Promise<void>((resolve, reject) => {
    const complete = (error?: unknown) => error ? reject(error) : resolve();
    if (req.session) {
      req.session.destroy(complete);
    } else {
      // A failed conditional write detaches the session from Express and retains its ID.
      req.sessionStore.destroy(req.sessionID, complete);
    }
  });
}

export async function invalidateUnverifiedSession(req: Request, res: Response): Promise<void> {
  await clearLocalSession(req, res);
  sendSignInRequired(req, res);
}

export function sendSignInRequired(req: Request, res: Response): void {
  if (req.path === AUTH.ROUTE.DEFAULT_AUTH_ROUTE || req.path === AUTH.ROUTE.KEEPALIVE_ROUTE) {
    res.send(false);
  } else if (req.headers?.['sec-fetch-dest'] === 'document') {
    res.redirect(AUTH.ROUTE.LOGIN);
  } else {
    res.status(401).send({ message: 'Unauthorized' });
  }
}

export function setRolesCookie(res: Response, roles: string[]): void {
  res.cookie(getConfigValue(COOKIE_ROLES), roles, { httpOnly: true });
  res.locals.rolesCookieSet = true;
}

export function queueRolesCookie(req: Request, res: Response, roles: string[]): void {
  const sessionIsCurrent = createRoleSessionCheck(req);
  const sessionId = req.sessionID;
  const { end, flushHeaders, write, writeHead } = res;
  const pending: (() => void)[] = [];
  let ready = false;
  let endQueued = false;
  let streamPaused = false;
  res.locals.rolesCookieSet = true;

  function deferUntilSessionChecked(send: () => void): boolean {
    if (ready || res.headersSent) {
      return false;
    }

    pending.push(send);
    if (pending.length === 1) {
      const deadline = AbortSignal.timeout(ROLES_COOKIE_SESSION_CHECK_TIMEOUT_MS);
      void awaitWithDeadline(sessionIsCurrent(), deadline).catch(() => false).then((current) => {
        ready = true;
        const operations = pending.splice(0);
        if (res.destroyed) {
          return;
        }
        if (current && !res.headersSent) {
          res.set('Cache-Control', 'private, no-store');
          setRolesCookie(res, roles);
        } else if (!current && req.sessionID === sessionId) {
          // Do not let Express save or touch a session whose state could not be confirmed.
          delete req.session;
        }

        for (const operation of operations) {
          operation();
        }
        // Resume a source paused by the session check unless the socket still needs to drain.
        if (streamPaused && !endQueued && !res.writableNeedDrain && !res.writableEnded && !res.destroyed) {
          res.emit('drain');
        }
      }).catch((error) => res.destroy(error));
    }
    return true;
  }

  res.write = (...args: unknown[]) => {
    const send = () => Reflect.apply(write, res, args);
    if (deferUntilSessionChecked(send)) {
      streamPaused = true;
      return false;
    }
    return send();
  };

  res.end = (...args: unknown[]) => {
    if (endQueued) {
      return res;
    }
    const send = () => Reflect.apply(end, res, args);
    if (deferUntilSessionChecked(send)) {
      endQueued = true;
      return res;
    }
    return send();
  };

  res.writeHead = (...args: unknown[]) => {
    const send = () => Reflect.apply(writeHead, res, args);
    return deferUntilSessionChecked(send) ? res : send();
  };

  res.flushHeaders = () => {
    const send = () => flushHeaders.call(res);
    if (!deferUntilSessionChecked(send)) {
      send();
    }
  };
}

async function awaitWithDeadline<T>(operation: Promise<T>, deadline: AbortSignal): Promise<T> {
  let abortListener: ReturnType<typeof addAbortListener>;
  const timedOut = new Promise<never>((_resolve, reject) => {
    abortListener = addAbortListener(deadline, () => reject(deadline.reason));
  });

  try {
    return await Promise.race([operation, timedOut]);
  } finally {
    abortListener[Symbol.dispose]();
  }
}

export async function refreshSessionRoles(user: SessionRoleUser): Promise<void> {
  // The Passport profile retains the sign-in subject after the token set is replaced.
  const expectedSubject = user.userinfo.sub;
  if (typeof expectedSubject !== 'string' || !expectedSubject.trim()) {
    throw new OidcSignInRequiredError('The authenticated session has no OIDC subject');
  }

  const client = oidc.getClient();
  const token = user.tokenset?.accessToken;
  if (!client || !token) {
    throw new Error('Unable to load roles without an OIDC client and access token');
  }

  const deadline = AbortSignal.timeout(IDAM_USERINFO_TIMEOUT_MS);
  // Apply the deadline before any role changes so a late response cannot update the session.
  const { roles, sub } = await awaitWithDeadline(client.userinfo(token), deadline);
  if (sub !== expectedSubject) {
    throw new OidcSignInRequiredError('UserInfo subject does not match the authenticated session');
  }
  if (!Array.isArray(roles) || roles.some((role) => typeof role !== 'string')) {
    throw new Error('IDAM UserInfo did not contain valid roles');
  }

  user.userinfo.roles = roles;
  delete user.rolesNeedRefresh;
}
