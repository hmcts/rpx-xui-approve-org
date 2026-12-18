import { AUTH, oidc } from '@hmcts/rpx-xui-node-lib';
import { Request, Response } from 'express';
import { clearLocalSession, refreshSessionRoles, SessionRoleUser } from './session-roles';
import { saveCurrentRoleSession, trackRoleSession } from './session-write';

type PassportSession = Request['session'] & { passport?: { user?: SessionRoleUser } };

export function isLogoutRequest(req: Request): boolean {
  return (req.method === 'GET' || req.method === 'HEAD')
    && req.path.replace(/\/$/, '').toLowerCase() === AUTH.ROUTE.LOGOUT;
}

export async function logoutLocally(req: Request, res: Response): Promise<void> {
  await clearLocalSession(req, res);

  if (req.query.noredirect) {
    res.status(200).send({ message: 'You have been logged out!' });
  } else {
    res.redirect('/signed-out');
  }
}

export function guardPendingLogout(keepAlive: typeof oidc.keepAliveHandler): typeof oidc.keepAliveHandler {
  return (req, res, next) => {
    trackRoleSession(req);
    if (isLogoutRequest(req)) {
      const user = (req.session as PassportSession)?.passport?.user;
      if (user?.rolesNeedRefresh) {
        return refreshSessionRoles(user).then(async () => {
          if (await saveCurrentRoleSession(req) === 'saved') {
            return next();
          }
          return logoutLocally(req, res);
        }, () => logoutLocally(req, res)).catch(next);
      }
    }
    return keepAlive(req, res, next);
  };
}

export const guardedOidcKeepAlive = guardPendingLogout(oidc.keepAliveHandler);
