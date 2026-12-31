import { xuiNode } from '@hmcts/rpx-xui-node-lib';
import { expect } from './test/shared/testSetup';
import 'mocha';
import * as sinon from 'sinon';

function layerMatchesPath(layer: any, path: string): boolean {
  if (layer.slash || layer.regexp?.fast_slash) {
    return false;
  }

  if (typeof layer.match === 'function') {
    return layer.match(path);
  }

  return Boolean(layer.regexp?.test(path));
}

function hasMountedPath(router: any, path: string): boolean {
  return router.stack.some((layer) => layerMatchesPath(layer, path));
}

describe('routes', () => {
  let authenticateStub: sinon.SinonStub;

  beforeEach(() => {
    authenticateStub = sinon.stub(xuiNode, 'authenticate');
  });

  afterEach(() => {
    sinon.restore();
  });

  describe('router configuration', () => {
    it('should export a router', () => {
      delete require.cache[require.resolve('./routes')];
      const router = require('./routes').default;

      expect(router).to.exist;
      expect(router).to.be.a('function');
    });

    it('should configure environment route without authentication', () => {
      delete require.cache[require.resolve('./routes')];
      const router = require('./routes').default;

      expect(router.stack).to.be.an('array');
      expect(router.stack.length).to.be.greaterThan(0);

      // First route should be environment (open route)
      const environmentRoute = router.stack[0];
      expect(layerMatchesPath(environmentRoute, '/environment/config')).to.be.true;
      expect(router.stack[1].handle).to.equal(authenticateStub);
    });

    it('should verify pending sessions between authentication and the protected routes', () => {
      delete require.cache[require.resolve('./routes')];
      const router = require('./routes').default;
      const { attach } = require('./auth');

      expect(router.stack[1].handle).to.equal(authenticateStub);
      expect(router.stack[2].handle).to.equal(attach);
      expect(layerMatchesPath(router.stack[3], '/user/details')).to.be.true;
    });

    it('should configure all protected routes', () => {
      delete require.cache[require.resolve('./routes')];
      const router = require('./routes').default;

      expect(router.stack.length).to.be.greaterThan(10);

      expect(hasMountedPath(router, '/user/details')).to.be.true;
      expect(hasMountedPath(router, '/decisions/states')).to.be.true;
      expect(hasMountedPath(router, '/organisations')).to.be.true;
      expect(hasMountedPath(router, '/pba/status/pending')).to.be.true;
    });

    it('should configure monitoring-tools route', () => {
      delete require.cache[require.resolve('./routes')];
      const router = require('./routes').default;

      expect(hasMountedPath(router, '/monitoring-tools')).to.be.true;
    });

    it('should configure allUserListWithoutRoles route', () => {
      delete require.cache[require.resolve('./routes')];
      const router = require('./routes').default;

      expect(hasMountedPath(router, '/allUserListWithoutRoles')).to.be.true;
    });

    it('should configure reinviteUser route', () => {
      delete require.cache[require.resolve('./routes')];
      const router = require('./routes').default;

      expect(hasMountedPath(router, '/reinviteUser')).to.be.true;
    });

    it('should configure caseworkerdetails route', () => {
      delete require.cache[require.resolve('./routes')];
      const router = require('./routes').default;

      expect(hasMountedPath(router, '/caseworkerdetails')).to.be.true;
    });

    it('should configure getLovRefData route', () => {
      delete require.cache[require.resolve('./routes')];
      const router = require('./routes').default;

      expect(hasMountedPath(router, '/getLovRefData')).to.be.true;
    });
  });
});
