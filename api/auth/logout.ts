import { AUTH, AuthOptions, http as sdkHttp, oidc } from '@hmcts/rpx-xui-node-lib';
import { NextFunction, Request, Response } from 'express';
import { format } from 'node:url';
import { getLogger } from '../lib/log4jui';
import { clearLocalSession, refreshSessionRoles, SessionRoleUser } from './session-roles';
import { saveCurrentRoleSession, trackRoleSession } from './session-write';

const logger = getLogger('auth/logout');
const IDAM_KEEPALIVE_TIMEOUT_MS = 5000;
const IDAM_REVOCATION_TIMEOUT_MS = 5000;

type PassportSession = Request['session'] & { passport?: { user?: SessionRoleUser } };

const logoutKeepAlive = new WeakMap<Request, { timer: NodeJS.Timeout; completed: boolean }>();

export function isLogoutRequest(req: Request): boolean {
  return (req.method === 'GET' || req.method === 'HEAD')
    && req.path.replace(/\/$/, '').toLowerCase() === AUTH.ROUTE.LOGOUT;
}

function sendLogoutResponse(req: Request, res: Response, redirect = '/signed-out'): void {
  if (req.query.noredirect) {
    res.status(200).send({ message: 'You have been logged out!' });
  } else {
    res.redirect(redirect);
  }
}

export async function logoutLocally(req: Request, res: Response): Promise<void> {
  await clearLocalSession(req, res);
  sendLogoutResponse(req, res);
}

export function createLogout(
  strategy: Pick<typeof oidc, 'getAuthorization' | 'getSSOLogoutUrl' | 'urlFromToken'>,
  options: Pick<AuthOptions, 'clientID' | 'clientSecret' | 'logoutURL'>
): typeof oidc.logout {
  return async (req, res, next) => {
    const user = (req.session as PassportSession)?.passport?.user;
    const tokens = user?.rolesNeedRefresh ? undefined : user?.tokenset;

    try {
      await clearLocalSession(req, res);
    } catch (error) {
      return next(error);
    }

    if (!tokens?.accessToken) {
      return sendLogoutResponse(req, res);
    }

    const authorization = strategy.getAuthorization(options.clientID, options.clientSecret);
    const signal = AbortSignal.timeout(IDAM_REVOCATION_TIMEOUT_MS);
    let allRevoked = true;
    for (const token of [tokens.accessToken, tokens.refreshToken]) {
      if (token) {
        try {
          await sdkHttp.delete(strategy.urlFromToken(options.logoutURL, token), {
            headers: { Authorization: authorization },
            signal
          });
        } catch {
          allRevoked = false;
          if (signal.aborted) {
            break;
          }
        }
      }
    }

    if (!allRevoked) {
      logger.warn('Could not revoke all IDAM tokens during logout');
      return sendLogoutResponse(req, res);
    }

    if (req.query.noredirect) {
      return sendLogoutResponse(req, res);
    }
    const aoUrl = format({ protocol: req.protocol, host: req.get('host') });
    sendLogoutResponse(req, res, strategy.getSSOLogoutUrl(aoUrl, tokens.idToken) ?? AUTH.ROUTE.LOGIN);
  };
}

export function beginLogoutRoleVerification(req: Request): boolean {
  const check = logoutKeepAlive.get(req);
  if (check) {
    clearTimeout(check.timer);
  }
  return !check?.completed;
}

export async function continueVerifiedLogout(req: Request, res: Response, next: NextFunction): Promise<void> {
  let saved = false;
  try {
    saved = await saveCurrentRoleSession(req) === 'saved';
  } catch {
    logger.warn('Could not save verified roles during logout');
  }

  if (saved) {
    return next();
  }
  await logoutLocally(req, res);
}

export function guardPendingLogout(keepAlive: typeof oidc.keepAliveHandler): typeof oidc.keepAliveHandler {
  return (req, res, next) => {
    trackRoleSession(req);
    if (!isLogoutRequest(req)) {
      return keepAlive(req, res, next);
    }

    const user = (req.session as PassportSession)?.passport?.user;
    if (user?.rolesNeedRefresh) {
      return refreshSessionRoles(user).then(
        () => continueVerifiedLogout(req, res, next),
        () => logoutLocally(req, res)
      ).catch(next);
    }

    // The SDK checks or refreshes tokens before reaching the logout handler.
    const check = {
      timer: setTimeout(() => finish(new Error('IDAM keepalive timed out')), IDAM_KEEPALIVE_TIMEOUT_MS).unref(),
      completed: false
    };
    logoutKeepAlive.set(req, check);

    function finish(error?: unknown): void {
      if (check.completed) {
        return;
      }
      check.completed = true;
      clearTimeout(check.timer);
      if (error) {
        logger.warn('Could not complete IDAM keepalive during logout');
        void logoutLocally(req, res).catch(next);
      } else {
        next();
      }
    }

    return keepAlive(req, res, finish).catch(finish);
  };
}

export const guardedOidcKeepAlive = guardPendingLogout(oidc.keepAliveHandler);
