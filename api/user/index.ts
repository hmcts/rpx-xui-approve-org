import * as express from 'express';
import { queueRolesCookie } from '../auth/session-roles';
import { getConfigValue } from '../configuration';
import { USER_TIMEOUT_IN_SECONDS } from '../configuration/references';
import * as log4jui from '../lib/log4jui';
import { objectContainsOnlySafeCharacters } from '../lib/util';
const logger = log4jui.getLogger('auth');

export const router = express.Router({ mergeParams: true });
router.get('/details', handleUserRoute);

function handleUserRoute(req, res) {
  res.set('Cache-Control', 'private, no-store');
  const passportUser = req.session.passport?.user?.userinfo;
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
    if (!res.locals.rolesCookieSet && Array.isArray(passportUser?.roles)) {
      queueRolesCookie(req, res, passportUser.roles);
    }
    res.send(payload);
  } catch (error) {
    logger.info(error);
    const errReport = JSON.stringify({ apiError: error, apiStatusCode: error.statusCode, message: '' });
    res.status(500).send(errReport);
  }
}
export default router;
