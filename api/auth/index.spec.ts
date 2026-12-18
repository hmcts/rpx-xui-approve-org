import { AUTH, oidc } from '@hmcts/rpx-xui-node-lib';
import { expect } from '../test/shared/testSetup';
import 'mocha';
import * as sinon from 'sinon';
import { attach } from './index';
import * as appInsights from '../lib/appInsights';
import * as log4jui from '../lib/log4jui';
import { createMockEnhancedRequest, createMockResponse, createMockNextFunction, createOidcSessionUser } from '../test/shared/authMocks';
import { createMockAxiosInstance } from '../test/shared/httpMocks';
import { createConfigMock } from '../test/shared/configMocks';

describe('auth/index', () => {
  let configMock: any;
  let httpStub: any;
  let mockAxiosInstance: any;
  let xuiNodeStub: any;
  let appInsightsClientStub: any;
  let loggerStub: any;
  let userinfo: sinon.SinonStub;

  beforeEach(() => {
    configMock = createConfigMock({
      'cookies.roles': 'roles'
    });

    mockAxiosInstance = createMockAxiosInstance();
    httpStub = sinon.stub().returns(mockAxiosInstance);

    xuiNodeStub = {
      on: sinon.stub()
    };

    appInsightsClientStub = {
      trackEvent: sinon.stub()
    };

    loggerStub = {
      warn: sinon.stub(),
      info: sinon.stub(),
      error: sinon.stub()
    };

    userinfo = sinon.stub();
    sinon.stub(oidc, 'getClient').returns({ userinfo } as unknown as ReturnType<typeof oidc.getClient>);
    sinon.stub(require('../configuration'), 'getConfigValue').callsFake(configMock.getConfigValue);
    sinon.stub(require('../lib/http'), 'http').callsFake(httpStub);
    sinon.stub(appInsights, 'client').value(appInsightsClientStub);
    sinon.stub(log4jui, 'getLogger').returns(loggerStub);
    const rpxXuiNodeLib = require('@hmcts/rpx-xui-node-lib');
    sinon.stub(rpxXuiNodeLib, 'xuiNode').value(xuiNodeStub);
  });

  afterEach(() => {
    sinon.restore();
  });

  describe('attach middleware', () => {
    it('should attach http client to request when not present', async () => {
      const mockRequest = createMockEnhancedRequest({
        http: undefined
      });
      const mockResponse = createMockResponse();
      const mockNext = createMockNextFunction();

      await attach(mockRequest as any, mockResponse as any, mockNext);

      expect(httpStub).to.have.been.calledWith(mockRequest);
      expect(mockRequest.http).to.equal(mockAxiosInstance);
      expect(mockNext).to.have.been.called;
    });

    it('should not replace existing http client', async () => {
      const existingHttpClient = createMockAxiosInstance();
      const mockRequest = createMockEnhancedRequest({
        http: existingHttpClient
      });
      const mockResponse = createMockResponse();
      const mockNext = createMockNextFunction();

      await attach(mockRequest as any, mockResponse as any, mockNext);

      expect(httpStub).not.to.have.been.called;
      expect(mockRequest.http).to.equal(existingHttpClient);
      expect(mockNext).to.have.been.called;
    });

    it('should always call next function', async () => {
      const mockRequest = createMockEnhancedRequest();
      const mockResponse = createMockResponse();
      const mockNext = createMockNextFunction();

      const result = await attach(mockRequest as any, mockResponse as any, mockNext);

      expect(mockNext).to.have.been.calledOnce;
      expect(mockNext).to.have.been.calledWith(); // Called with no arguments
      expect(result).to.be.undefined; // Function doesn't return anything
    });
  });

  describe('success callback registration', () => {
    it('should register authentication success and access denied event handlers', () => {
      // Re-import to trigger event registration
      delete require.cache[require.resolve('./index')];
      require('./index');

      expect(xuiNodeStub.on).to.have.callCount(2);
      expect(xuiNodeStub.on).to.have.been.calledWith(
        AUTH.EVENT.AUTHENTICATE_SUCCESS,
        sinon.match.func
      );
      expect(xuiNodeStub.on).to.have.been.calledWith(
        AUTH.EVENT.AUTHENTICATE_ACCESS_DENIED,
        sinon.match.func
      );

      // Verify the callback is the correct function by checking its behavior
      const registeredCallback = xuiNodeStub.on.getCall(0).args[1];
      expect(registeredCallback).to.be.a('function');
      expect(registeredCallback.length).to.equal(3); // Should accept req, res, next
    });
  });

  describe('access denied callback function', () => {
    let accessDeniedCallback: any;

    beforeEach(() => {
      delete require.cache[require.resolve('./index')];
      require('./index');
      accessDeniedCallback = xuiNodeStub.on.getCall(1).args[1];
    });

    it('should track citizen access denied details', () => {
      const mockRequest = createMockEnhancedRequest();
      const mockResponse = createMockResponse();
      const mockNext = createMockNextFunction();

      accessDeniedCallback(mockRequest, mockResponse, mockNext, {
        allowRolesRegex: 'prd-admin|cwd-admin',
        roles: ['citizen']
      });

      expect(loggerStub.warn).to.have.been.calledWith(
        'Post-auth role denied: user has no role matching prd-admin|cwd-admin'
      );
      expect(appInsightsClientStub.trackEvent).to.have.been.calledWith({
        name: 'ManageCasePostAuthRoleDenied',
        properties: {
          isCitizen: true,
          requiredRoleMatcher: 'prd-admin|cwd-admin',
          roles: 'citizen'
        }
      });
    });

    it('should handle missing access denied details', () => {
      const mockRequest = createMockEnhancedRequest();
      const mockResponse = createMockResponse();
      const mockNext = createMockNextFunction();

      accessDeniedCallback(mockRequest, mockResponse, mockNext);

      expect(appInsightsClientStub.trackEvent).to.have.been.calledWith({
        name: 'ManageCasePostAuthRoleDenied',
        properties: {
          isCitizen: false,
          requiredRoleMatcher: '',
          roles: ''
        }
      });
    });
  });

  describe('success callback function', () => {
    let successCallback: any;

    beforeEach(() => {
      delete require.cache[require.resolve('./session-roles')];
      delete require.cache[require.resolve('./index')];
      require('./index');

      // Extract the callback function from the xuiNode.on call
      successCallback = xuiNodeStub.on.getCall(0).args[1];
    });

    it('should set roles cookie and redirect when not refresh', () => {
      const mockRequest = createMockEnhancedRequest({
        session: {
          passport: {
            user: {
              userinfo: { roles: ['admin', 'user'] }
            }
          }
        },
        isRefresh: false
      });
      const mockResponse = createMockResponse();
      const mockNext = createMockNextFunction();

      const result = successCallback(mockRequest, mockResponse, mockNext);

      expect(mockResponse.cookie).to.have.been.calledOnce;
      expect(mockResponse.cookie).to.have.been.calledWith('roles', ['admin', 'user'], { httpOnly: true });

      expect(mockResponse.redirect).to.have.been.calledOnce;
      expect(mockResponse.redirect).to.have.been.calledWith('/');

      expect(mockNext).not.to.have.been.called;

      expect(result).to.not.be.undefined;
    });

    it('should fetch current OIDC roles and update the cookie before continuing a refresh request', async () => {
      userinfo.resolves({ sub: 'user-1', roles: ['prd-admin'] });
      const user = await createOidcSessionUser(['prd-admin', 'xui-approver-userdata']);
      const res = createMockResponse();
      const next = createMockNextFunction();

      await successCallback({ isRefresh: true, session: { passport: { user } } }, res, next);

      expect(userinfo).to.have.been.calledOnceWith('refreshed-token');
      expect(user.userinfo.roles).to.deep.equal(['prd-admin']);
      expect(user).not.to.have.property('rolesNeedRefresh');
      expect(res.cookie).to.have.been.calledOnceWith('roles', ['prd-admin'], { httpOnly: true });
      expect(res.redirect).not.to.have.been.called;
      expect(next).to.have.been.calledOnceWithExactly();
    });

    it('should discard stale roles and keep the session retryable when fresh UserInfo cannot be used', async () => {
      userinfo.resolves({ sub: 'another-user', uid: 'user@example.com', roles: ['xui-approver-userdata'] });
      const user = await createOidcSessionUser(['prd-admin', 'xui-approver-userdata']);
      expect(user.userinfo.sub).to.equal('user-1');
      const res = createMockResponse();
      const next = createMockNextFunction();

      await successCallback({ isRefresh: true, session: { passport: { user } } }, res, next);

      expect(user.userinfo.roles).to.deep.equal([]);
      expect(user).to.have.property('rolesNeedRefresh', true);
      expect(res.cookie).to.have.been.calledOnceWith('roles', [], { httpOnly: true });
      expect(next).to.have.been.calledOnceWithExactly();
    });

    it('should reject refreshed roles if the Passport session has no subject', async () => {
      const user = await createOidcSessionUser(['prd-admin']);
      delete user.userinfo.sub;
      const res = createMockResponse();
      const next = createMockNextFunction();

      await successCallback({ isRefresh: true, session: { passport: { user } } }, res, next);

      expect(userinfo).not.to.have.been.called;
      expect(user.userinfo.roles).to.deep.equal([]);
      expect(user.rolesNeedRefresh).to.be.true;
      expect(res.cookie).to.have.been.calledOnceWith('roles', [], { httpOnly: true });
      expect(next).to.have.been.calledOnceWithExactly();
    });

    it('should handle missing roles gracefully', () => {
      const mockRequest = createMockEnhancedRequest({
        session: {
          passport: {
            user: {
              userinfo: { roles: undefined }
            }
          }
        },
        isRefresh: false
      });
      const mockResponse = createMockResponse();
      const mockNext = createMockNextFunction();

      expect(() => successCallback(mockRequest, mockResponse, mockNext)).not.to.throw();

      expect(mockResponse.cookie).to.have.been.calledOnce;
      expect(mockResponse.cookie).to.have.been.calledWith('roles', undefined, { httpOnly: true });

      expect(mockResponse.redirect).to.have.been.calledOnce;
      expect(mockResponse.redirect).to.have.been.calledWith('/');
      expect(mockNext).not.to.have.been.called;
    });

    it('should handle different role types gracefully', () => {
      const testCases = [
        { roles: [] },
        { roles: null },
        { roles: ['single-role'] },
        { roles: ['role1', 'role2', 'role3'] }
      ];

      testCases.forEach(({ roles }) => {
        const mockRequest = createMockEnhancedRequest({
          session: {
            passport: {
              user: {
                userinfo: { roles }
              }
            }
          },
          isRefresh: false
        });
        const mockResponse = createMockResponse();
        const mockNext = createMockNextFunction();

        expect(() => successCallback(mockRequest, mockResponse, mockNext)).not.to.throw();
        expect(mockResponse.cookie).to.have.been.calledWith('roles', roles, { httpOnly: true });
      });
    });
  });
});
