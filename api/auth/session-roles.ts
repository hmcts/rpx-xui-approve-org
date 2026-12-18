import { AUTH, oidc } from '@hmcts/rpx-xui-node-lib';
import { Request, Response } from 'express';
import { addAbortListener } from 'node:events';
import { getConfigValue } from '../configuration';
import { SESSION_COOKIE_NAME } from '../configuration/constants';
import { COOKIE_ROLES } from '../configuration/references';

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

async function waitForUserInfo<T>(lookup: Promise<T>, deadline: AbortSignal): Promise<T> {
  let abortListener: ReturnType<typeof addAbortListener>;
  const timedOut = new Promise<never>((_resolve, reject) => {
    abortListener = addAbortListener(deadline, () => reject(deadline.reason));
  });

  try {
    return await Promise.race([lookup, timedOut]);
  } finally {
    abortListener[Symbol.dispose]();
  }
}

export async function refreshSessionRoles(user: SessionRoleUser, deadline?: AbortSignal): Promise<void> {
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

  deadline?.throwIfAborted();
  const lookup = client.userinfo(token);
  // Apply the deadline before any role changes so a late response cannot update the session.
  const { roles, sub } = await (deadline ? waitForUserInfo(lookup, deadline) : lookup);
  if (sub !== expectedSubject) {
    throw new OidcSignInRequiredError('UserInfo subject does not match the authenticated session');
  }
  if (!Array.isArray(roles) || roles.some((role) => typeof role !== 'string')) {
    throw new Error('IDAM UserInfo did not contain valid roles');
  }

  user.userinfo.roles = roles;
  delete user.rolesNeedRefresh;
}
