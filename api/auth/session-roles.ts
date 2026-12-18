import { oidc } from '@hmcts/rpx-xui-node-lib';
import { Response } from 'express';
import { getConfigValue } from '../configuration';
import { COOKIE_ROLES } from '../configuration/references';

export interface SessionRoleUser {
  rolesNeedRefresh?: boolean;
  tokenset?: { accessToken?: string };
  userinfo: { roles: string[]; sub?: string };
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
    throw new Error('UserInfo subject does not match the authenticated session');
  }
  if (!Array.isArray(roles) || roles.some((role) => typeof role !== 'string')) {
    throw new Error('IDAM UserInfo did not contain valid roles');
  }

  user.userinfo.roles = roles;
  delete user.rolesNeedRefresh;
}
