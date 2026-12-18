import { AUTH, xuiNode } from '@hmcts/rpx-xui-node-lib';
import * as express from 'express';
import { NextFunction, Response } from 'express';
import { client } from '../lib/appInsights';
import { http } from '../lib/http';
import * as log4jui from '../lib/log4jui';
import { EnhancedRequest } from '../models/enhanced-request.interface';
import {
  invalidateMismatchedSession,
  OidcSubjectMismatchError,
  refreshSessionRoles,
  SessionRoleUser,
  setRolesCookie
} from './session-roles';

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

const successCallback = (req: EnhancedRequest, res: Response, next: NextFunction) => {
  const user: SessionRoleUser = req.session.passport.user;

  if (!req.isRefresh) {
    setRolesCookie(res, user.userinfo.roles);
    return res.redirect('/');
  }

  user.rolesNeedRefresh = true;
  user.userinfo.roles = [];
  const continueRequest = () => {
    setRolesCookie(res, user.userinfo.roles);
    next();
  };

  return refreshSessionRoles(user).then(continueRequest, (error: unknown) => {
    if (error instanceof OidcSubjectMismatchError) {
      logger.warn('Invalidating session after an OIDC subject mismatch');
      return invalidateMismatchedSession(req, res);
    }
    logger.warn('Could not reload roles after refreshing the session');
    continueRequest();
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
  if (!req.http) {
    req.http = http(req);
  }
  next();
}
