import type {} from '@dr.pogodin/csurf';
import { AUTH, xuiNode } from '@hmcts/rpx-xui-node-lib';
import * as express from 'express';
import { NextFunction, Response } from 'express';
import { client } from '../lib/appInsights';
import { http } from '../lib/http';
import * as log4jui from '../lib/log4jui';
import { EnhancedRequest } from '../models/enhanced-request.interface';
import { beginLogoutRoleVerification, continueVerifiedLogout, isLogoutRequest, logoutLocally } from './logout';
import {
  invalidateUnverifiedSession,
  OidcSignInRequiredError,
  queueRolesCookie,
  refreshSessionRoles,
  sendSignInRequired,
  SessionRoleUser,
  setRolesCookie
} from './session-roles';
import { saveCurrentRoleSession } from './session-write';

// once both todo's below are complete, we can remove this file
const logger = log4jui.getLogger('auth');
const POST_AUTH_ROLE_DENIED_EVENT = 'ManageCasePostAuthRoleDenied';

interface AccessDeniedDetails {
  allowRolesRegex?: string;
  roles?: string[];
  userinfo?: {
    roleCategory?: string;
    roles?: string[];
  };
}

async function commitRoleSession(req: EnhancedRequest, res: Response, reuseOnly = false): Promise<boolean> {
  const csrfSecret = req.session?.csrfSecret;
  const result = await saveCurrentRoleSession(req, reuseOnly);
  if (result === 'saved') {
    if (req.csrfToken && req.session.csrfSecret && req.session.csrfSecret !== csrfSecret) {
      const header = res.getHeader('Set-Cookie');
      const cookies = Array.isArray(header) ? header : header ? [String(header)] : [];
      res.setHeader('Set-Cookie', cookies.filter((cookie) => !cookie.startsWith('XSRF-TOKEN=')));
      res.cookie('XSRF-TOKEN', req.csrfToken(), { sameSite: 'strict', secure: true });
    }
    return true;
  }

  delete req.session;
  res.set('Cache-Control', 'private, no-store');
  if (result === 'ended') {
    sendSignInRequired(req, res);
  } else {
    res.status(503).send('Could not load user roles');
  }
  return false;
}

const successCallback = (req: EnhancedRequest, res: Response, next: NextFunction) => {
  const loggingOut = req.isRefresh && isLogoutRequest(req);
  if (loggingOut && !beginLogoutRoleVerification(req)) {
    return;
  }
  const user: SessionRoleUser = req.session.passport.user;

  if (!req.isRefresh) {
    setRolesCookie(res, user.userinfo.roles);
    return res.redirect('/');
  }

  user.rolesNeedRefresh = true;
  user.userinfo.roles = [];
  const continueRequest = async () => {
    if (loggingOut) {
      return continueVerifiedLogout(req, res, next);
    }
    if (!await commitRoleSession(req, res)) {
      return;
    }
    queueRolesCookie(req, res, user.userinfo.roles);
    next();
  };

  return refreshSessionRoles(user).then(continueRequest, (error: unknown) => {
    const signInRequired = error instanceof OidcSignInRequiredError;
    logger.warn(signInRequired ? error.message : 'Could not reload roles after refreshing the session');
    if (loggingOut) {
      return logoutLocally(req, res);
    }
    if (signInRequired) {
      return invalidateUnverifiedSession(req, res);
    }
    // Protected routes check the pending flag before attaching a downstream client.
    return continueRequest();
  }).catch(next);
};

const getUserRoles = (details?: AccessDeniedDetails): string[] => details?.roles || details?.userinfo?.roles || [];

const isCitizenUser = (details?: AccessDeniedDetails): boolean => {
  const roleCategory = details?.userinfo?.roleCategory?.toLowerCase();

  return roleCategory === 'citizen' || getUserRoles(details).some((role) => role.toLowerCase() === 'citizen');
};

export const accessDeniedCallback = (
  _req: EnhancedRequest,
  _res: Response,
  _next: NextFunction,
  details?: AccessDeniedDetails
) => {
  const requiredRoleMatcher = details?.allowRolesRegex || '';

  logger.warn(`Post-auth role denied: user has no role matching ${requiredRoleMatcher}`);

  if (client) {
    client.trackEvent({
      name: POST_AUTH_ROLE_DENIED_EVENT,
      properties: {
        isCitizen: isCitizenUser(details),
        requiredRoleMatcher,
        roles: getUserRoles(details).join(',')
      }
    });
  }
};

xuiNode.on(AUTH.EVENT.AUTHENTICATE_SUCCESS, successCallback);
xuiNode.on(AUTH.EVENT.AUTHENTICATE_ACCESS_DENIED, accessDeniedCallback);

export async function attach(req: EnhancedRequest, res: express.Response, next: express.NextFunction) {
  const user: SessionRoleUser | undefined = req.session?.passport?.user;
  const rolesNeedRefresh = user?.rolesNeedRefresh;

  if (rolesNeedRefresh) {
    // The refresh callback has already tried UserInfo on the request that replaced the token.
    if (req.isRefresh) {
      res.set('Cache-Control', 'private, no-store');
      return res.status(503).send('Could not load user roles');
    }

    try {
      await refreshSessionRoles(user);
    } catch (error) {
      if (error instanceof OidcSignInRequiredError) {
        logger.warn(error.message);
        return invalidateUnverifiedSession(req, res);
      }
      logger.warn('Could not verify the refreshed session for a protected request');
    }

    if (!await commitRoleSession(req, res, user.rolesNeedRefresh)) {
      return;
    }

    // Replace the role header that the node library populated from the pending session.
    req.headers['user-roles'] = user.userinfo.roles.join();
    queueRolesCookie(req, res, user.userinfo.roles);
  }

  if (rolesNeedRefresh || !req.http) {
    req.http = http(req);
  }
  next();
}
