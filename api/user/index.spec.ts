import { oidc } from '@hmcts/rpx-xui-node-lib';
import { expect } from '../test/shared/testSetup';
import 'mocha';
import * as sinon from 'sinon';
import { createOidcSessionUser } from '../test/shared/authMocks';
import { createMockLogger } from '../test/shared/loggerMocks';

describe('user/index', () => {
  let mockRequest: any;
  let mockResponse: any;
  let mockLogger: any;
  let configStub: any;
  let userinfo: sinon.SinonStub;

  beforeEach(() => {
    mockRequest = {
      session: {
        user: {
          id: 'test-user-id',
          email: 'test@example.com',
          name: 'Test User'
        }
      }
    };

    mockResponse = {
      send: sinon.stub(),
      clearCookie: sinon.stub(),
      set: sinon.stub(),
      cookie: sinon.stub(),
      status: sinon.stub().returnsThis()
    };

    mockLogger = createMockLogger();
    configStub = sinon.stub().returns('1800'); // 30 minutes
    configStub.withArgs('cookies.roles').returns('configured-roles');
    userinfo = sinon.stub();
    sinon.stub(oidc, 'getClient').returns({ userinfo } as unknown as ReturnType<typeof oidc.getClient>);

    sinon.stub(require('../lib/log4jui'), 'getLogger').returns(mockLogger);
    sinon.stub(require('../configuration'), 'getConfigValue').callsFake(configStub);
  });

  afterEach(() => {
    sinon.restore();
  });

  describe('handleUserRoute', () => {
    let router: any;

    beforeEach(() => {
      delete require.cache[require.resolve('../auth/session-roles')];
      delete require.cache[require.resolve('./index')];
      const module = require('./index');
      router = module.router;
    });

    it('should return user details with timeout configuration', () => {
      const handler = router.stack[0].route.stack[0].handle;
      handler(mockRequest, mockResponse);

      expect(configStub).to.have.been.calledWith('userTimeoutInSeconds');

      const sentData = JSON.parse(mockResponse.send.getCall(0).args[0]);
      expect(sentData).to.deep.include({
        id: 'test-user-id',
        email: 'test@example.com',
        name: 'Test User',
        idleTime: 1800000, // 1800 * 1000
        timeout: 600
      });
    });

    it('should handle missing user session', () => {
      mockRequest.session = {};

      const handler = router.stack[0].route.stack[0].handle;
      handler(mockRequest, mockResponse);

      const sentData = JSON.parse(mockResponse.send.getCall(0).args[0]);
      expect(sentData).to.deep.include({
        idleTime: 1800000,
        timeout: 600
      });
    });

    it('should return OIDC user details and replace the old roles cookie', () => {
      mockRequest.session = {
        passport: {
          user: {
            userinfo: {
              uid: 'oidc-user@example.com',
              roles: ['prd-admin']
            }
          }
        }
      };

      const handler = router.stack[0].route.stack[0].handle;
      handler(mockRequest, mockResponse);

      const sentData = JSON.parse(mockResponse.send.getCall(0).args[0]);
      expect(sentData.email).to.equal('oidc-user@example.com');
      expect(sentData.roles).to.deep.equal(['prd-admin']);
      expect(mockResponse.cookie).to.have.been.calledOnceWith('configured-roles', ['prd-admin'], { httpOnly: true });
      expect(mockResponse.set).to.have.been.calledWith('Cache-Control', 'private, no-store');
      expect(userinfo).not.to.have.been.called;
    });

    it('should return authenticated roles when legacy session user details are also present', () => {
      mockRequest.session.user.roles = ['legacy-role'];
      mockRequest.session.passport = { user: { userinfo: { roles: ['prd-admin'] } } };

      const handler = router.stack[0].route.stack[0].handle;
      handler(mockRequest, mockResponse);

      const sentData = JSON.parse(mockResponse.send.getCall(0).args[0]);
      expect(sentData.email).to.equal('test@example.com');
      expect(sentData.roles).to.deep.equal(['prd-admin']);
    });

    it('should leave the cookie already written by the refresh callback alone', () => {
      mockRequest.isRefresh = true;
      mockRequest.session.passport = { user: { userinfo: { roles: ['prd-admin'] } } };

      const handler = router.stack[0].route.stack[0].handle;
      handler(mockRequest, mockResponse);

      expect(mockResponse.cookie).not.to.have.been.called;
      expect(JSON.parse(mockResponse.send.firstCall.args[0]).roles).to.deep.equal(['prd-admin']);
    });

    it('should retry UserInfo on the next request after an unsuccessful refresh', async () => {
      userinfo.resolves({ sub: 'user-1', roles: ['prd-admin'] });
      const user = await createOidcSessionUser([]);
      user.rolesNeedRefresh = true;
      mockRequest.session.passport = { user };

      const handler = router.stack[0].route.stack[0].handle;
      await handler(mockRequest, mockResponse);

      expect(userinfo).to.have.been.calledOnceWith('refreshed-token');
      expect(user.rolesNeedRefresh).to.be.undefined;
      expect(JSON.parse(mockResponse.send.firstCall.args[0]).roles).to.deep.equal(['prd-admin']);
      expect(mockResponse.cookie).to.have.been.calledOnceWith('configured-roles', ['prd-admin'], { httpOnly: true });
    });

    it('should return a retryable error without fetching UserInfo twice on the same request', async () => {
      mockRequest.isRefresh = true;
      mockRequest.session.passport = { user: { rolesNeedRefresh: true, userinfo: { roles: [] } } };

      const handler = router.stack[0].route.stack[0].handle;
      await handler(mockRequest, mockResponse);

      expect(mockResponse.status).to.have.been.calledOnceWith(503);
      expect(userinfo).not.to.have.been.called;
    });

    it('should keep roles invalidated when UserInfo is still unavailable', async () => {
      userinfo.rejects(new Error('IDAM unavailable'));
      const user = await createOidcSessionUser([]);
      user.rolesNeedRefresh = true;
      mockRequest.session.passport = { user };

      const handler = router.stack[0].route.stack[0].handle;
      await handler(mockRequest, mockResponse);

      expect(userinfo).to.have.been.calledOnceWith('refreshed-token');
      expect(user.rolesNeedRefresh).to.be.true;
      expect(mockResponse.status).to.have.been.calledOnceWith(503);
      expect(mockResponse.cookie).not.to.have.been.called;
    });

    it('should destroy the session if UserInfo identifies a different account on retry', async () => {
      userinfo.resolves({ sub: 'another-user', roles: ['xui-approver-userdata'] });
      const user = await createOidcSessionUser([]);
      user.rolesNeedRefresh = true;
      const destroy = sinon.stub().callsArg(0);
      mockRequest.session = { passport: { user }, destroy };

      const handler = router.stack[0].route.stack[0].handle;
      await handler(mockRequest, mockResponse);

      expect(user.userinfo.roles).to.deep.equal([]);
      expect(destroy).to.have.been.calledOnce;
      expect(mockResponse.clearCookie).to.have.been.calledWith('ao-webapp', { httpOnly: true });
      expect(mockResponse.clearCookie).to.have.been.calledWith('configured-roles', { httpOnly: true });
      expect(mockResponse.status).to.have.been.calledOnceWith(401);
      expect(mockResponse.cookie).not.to.have.been.called;
    });

    it('should handle JSON stringify error', () => {
      // Create a circular reference to cause JSON.stringify to fail
      mockRequest.session.user.circular = mockRequest.session.user;

      const handler = router.stack[0].route.stack[0].handle;
      handler(mockRequest, mockResponse);

      expect(mockLogger.info).to.have.been.called;
      expect(mockResponse.status).to.have.been.calledWith(500);

      const errorResponse = JSON.parse(mockResponse.send.getCall(0).args[0]);
      expect(errorResponse).to.have.property('apiError');
      expect(errorResponse).to.have.property('message', '');
    });

    it('should handle different timeout values', () => {
      configStub.returns('3600'); // 1 hour

      const handler = router.stack[0].route.stack[0].handle;
      handler(mockRequest, mockResponse);

      const sentData = JSON.parse(mockResponse.send.getCall(0).args[0]);
      expect(sentData.idleTime).to.equal(3600000); // 3600 * 1000
    });
  });

  describe('module exports', () => {
    it('should export router', () => {
      const module = require('./index');
      expect(module.router).to.exist;
      expect(module.default).to.exist;
    });

    it('should have GET route configured for /details', () => {
      const module = require('./index');
      const router = module.router;

      expect(router).to.be.a('function');
      expect(router.stack).to.be.an('array');
      expect(router.stack).to.have.length(1);
    });
  });
});
