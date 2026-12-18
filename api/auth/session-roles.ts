import { AUTH, oidc } from '@hmcts/rpx-xui-node-lib';
import { Request, Response } from 'express';
import { getConfigValue } from '../configuration';
import { SESSION_COOKIE_NAME } from '../configuration/constants';
import { COOKIE_ROLES } from '../configuration/references';

export interface SessionRoleUser {
  rolesNeedRefresh?: boolean;
  tokenset?: { accessToken?: string };
  userinfo: { roles: string[]; sub?: string };
}

export class OidcSubjectMismatchError extends Error {
  constructor() {
    super('UserInfo subject does not match the authenticated session');
    Object.setPrototypeOf(this, OidcSubjectMismatchError.prototype);
  }
}

export async function invalidateMismatchedSession(req: Request, res: Response): Promise<void> {
  res.set('Cache-Control', 'private, no-store');
  res.clearCookie(SESSION_COOKIE_NAME, { httpOnly: true });
  res.clearCookie(getConfigValue(COOKIE_ROLES), { httpOnly: true });

  await new Promise<void>((resolve, reject) => {
    req.session.destroy((error) => error ? reject(error) : resolve());
  });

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
}

export async function refreshSessionRoles(user: SessionRoleUser): Promise<void> {
  const client = oidc.getClient();
  const token = user.tokenset?.accessToken;
  if (!client || !token) {
    throw new Error('Unable to load roles without an OIDC client and access token');
  }

  // The Passport profile retains the sign-in subject after the token set is replaced.
  const expectedSubject = user.userinfo.sub;
  if (typeof expectedSubject !== 'string' || !expectedSubject.trim()) {
    throw new Error('The authenticated session has no OIDC subject');
  }

  const { roles, sub } = await client.userinfo(token);
  if (sub !== expectedSubject) {
    throw new OidcSubjectMismatchError();
  }
  if (!Array.isArray(roles) || roles.some((role) => typeof role !== 'string')) {
    throw new Error('IDAM UserInfo did not contain valid roles');
  }

  user.userinfo.roles = roles;
  delete user.rolesNeedRefresh;
}
