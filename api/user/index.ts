import * as express from 'express';
import { invalidateMismatchedSession, OidcSubjectMismatchError, refreshSessionRoles, setRolesCookie } from '../auth/session-roles';
import { getConfigValue } from '../configuration';
import { USER_TIMEOUT_IN_SECONDS } from '../configuration/references';
import * as log4jui from '../lib/log4jui';
import { objectContainsOnlySafeCharacters } from '../lib/util';
const logger = log4jui.getLogger('auth');

export const router = express.Router({ mergeParams: true });
router.get('/details', handleUserRoute);

async function handleUserRoute(req, res) {
  res.set('Cache-Control', 'private, no-store');
  const user = req.session.passport?.user;
  if (user?.rolesNeedRefresh) {
    if (req.isRefresh) {
      return res.status(503).send('Could not load user roles');
    }
    try {
      await refreshSessionRoles(user);
    } catch (error) {
      if (error instanceof OidcSubjectMismatchError) {
        logger.warn('Invalidating session after an OIDC subject mismatch on retry');
        return invalidateMismatchedSession(req, res);
      }
      logger.warn('Could not reload roles for the user-details request');
      return res.status(503).send('Could not load user roles');
    }
  }

  const passportUser = user?.userinfo;
  const sessionUser = req.session.user || passportUser || {};
  const UserDetails = {
    ...sessionUser,
    roles: passportUser?.roles ?? sessionUser.roles,
    email: sessionUser.email || sessionUser.emailId || sessionUser.uid,
    idleTime: +getConfigValue(USER_TIMEOUT_IN_SECONDS) * 1000,
    timeout: 600
  };

  try {
    const payload = JSON.stringify(UserDetails);
    if (!objectContainsOnlySafeCharacters(UserDetails)) {
      return res.status(400).send('Invalid user details');
    }
    if (!req.isRefresh && Array.isArray(passportUser?.roles)) {
      setRolesCookie(res, passportUser.roles);
    }
    res.send(payload);
  } catch (error) {
    logger.info(error);
    const errReport = JSON.stringify({ apiError: error, apiStatusCode: error.statusCode, message: '' });
    res.status(500).send(errReport);
  }
}
export default router;
