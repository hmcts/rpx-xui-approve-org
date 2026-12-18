import { AUTH, oidc, xuiNode } from '@hmcts/rpx-xui-node-lib';
import * as express from 'express';
import * as session from 'express-session';
import { once } from 'node:events';
import { AddressInfo } from 'node:net';
import { Passport } from 'passport';
import { expect } from '../test/shared/testSetup';
import 'mocha';
import * as sinon from 'sinon';
import { attach } from './index';
import * as appInsights from '../lib/appInsights';
import * as log4jui from '../lib/log4jui';
import routes from '../routes';
import { createMockEnhancedRequest, createMockResponse, createMockNextFunction, createOidcSessionUser } from '../test/shared/authMocks';
import { createMockAxiosInstance } from '../test/shared/httpMocks';
import { createConfigMock } from '../test/shared/configMocks';

describe('auth/index', () => {
  let configMock: any;
  let httpStub: any;
  let mockAxiosInstance: any;
  let onStub: sinon.SinonStub;
  let appInsightsClientStub: any;
  let loggerStub: any;
  let userinfo: sinon.SinonStub;

  beforeEach(() => {
    configMock = createConfigMock({
      'cookies.roles': 'roles',
      'services.rdProfessionalApi': 'https://prd.example.test'
    });

    mockAxiosInstance = createMockAxiosInstance();
    httpStub = sinon.stub().returns(mockAxiosInstance);

    onStub = sinon.stub(xuiNode, 'on').returns(xuiNode);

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

    it('should invalidate the session if the retried UserInfo request identifies a different account', async () => {
      userinfo.resolves({ sub: 'another-user', roles: ['prd-admin'] });
      const user = await createOidcSessionUser([]);
      user.rolesNeedRefresh = true;
      const destroy = sinon.stub().callsArg(0);
      const req = { session: { passport: { user }, destroy }, path: '/organisations' };
      const res = createMockResponse();
      const next = createMockNextFunction();

      await attach(req as any, res as any, next);

      expect(userinfo).to.have.been.calledOnceWith('refreshed-token');
      expect(user.userinfo.roles).to.deep.equal([]);
      expect(destroy).to.have.been.calledOnce;
      expect(res.clearCookie).to.have.been.calledWith('ao-webapp', { httpOnly: true });
      expect(res.clearCookie).to.have.been.calledWith('roles', { httpOnly: true });
      expect(res.status).to.have.been.calledOnceWith(401);
      expect(httpStub).not.to.have.been.called;
      expect(next).not.to.have.been.called;
    });
  });

  describe('success callback registration', () => {
    it('should register authentication success and access denied event handlers', () => {
      // Re-import to trigger event registration
      delete require.cache[require.resolve('./index')];
      require('./index');

      expect(onStub).to.have.callCount(2);
      expect(onStub).to.have.been.calledWith(
        AUTH.EVENT.AUTHENTICATE_SUCCESS,
        sinon.match.func
      );
      expect(onStub).to.have.been.calledWith(
        AUTH.EVENT.AUTHENTICATE_ACCESS_DENIED,
        sinon.match.func
      );

      // Verify the callback is the correct function by checking its behavior
      const registeredCallback = onStub.getCall(0).args[1];
      expect(registeredCallback).to.be.a('function');
      expect(registeredCallback.length).to.equal(3); // Should accept req, res, next
    });
  });

  describe('access denied callback function', () => {
    let accessDeniedCallback: any;

    beforeEach(() => {
      delete require.cache[require.resolve('./index')];
      require('./index');
      accessDeniedCallback = onStub.getCall(1).args[1];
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
      successCallback = onStub.getCall(0).args[1];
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

    it('should destroy the session and stop the request if UserInfo returns a different subject', async () => {
      userinfo.resolves({ sub: 'another-user', uid: 'user@example.com', roles: ['xui-approver-userdata'] });
      const user = await createOidcSessionUser(['prd-admin', 'xui-approver-userdata']);
      expect(user.userinfo.sub).to.equal('user-1');
      const destroy = sinon.stub().callsArg(0);
      const res = createMockResponse();
      const next = createMockNextFunction();

      await successCallback({ isRefresh: true, path: '/api/organisations', session: { passport: { user }, destroy } }, res, next);

      expect(user.userinfo.roles).to.deep.equal([]);
      expect(destroy).to.have.been.calledOnce;
      expect(res.clearCookie).to.have.been.calledWith('ao-webapp', { httpOnly: true });
      expect(res.clearCookie).to.have.been.calledWith('roles', { httpOnly: true });
      expect(res.status).to.have.been.calledOnceWith(401);
      expect(res.cookie).not.to.have.been.called;
      expect(next).not.to.have.been.called;
    });

    it('should report the session as signed out if the mismatch occurs during an authentication check', async () => {
      userinfo.resolves({ sub: 'another-user', roles: ['prd-admin'] });
      const user = await createOidcSessionUser(['prd-admin']);
      const destroy = sinon.stub().callsArg(0);
      const res = createMockResponse();
      const next = createMockNextFunction();

      await successCallback({
        isRefresh: true,
        path: AUTH.ROUTE.DEFAULT_AUTH_ROUTE,
        session: { passport: { user }, destroy }
      }, res, next);

      expect(destroy).to.have.been.calledOnce;
      expect(res.send).to.have.been.calledOnceWith(false);
      expect(next).not.to.have.been.called;
    });

    it('should redirect a document navigation to login after invalidating the session', async () => {
      userinfo.resolves({ sub: 'another-user', roles: ['prd-admin'] });
      const user = await createOidcSessionUser(['prd-admin']);
      const destroy = sinon.stub().callsArg(0);
      const res = createMockResponse();
      const next = createMockNextFunction();

      await successCallback({
        isRefresh: true,
        path: '/organisation',
        headers: { 'sec-fetch-dest': 'document' },
        session: { passport: { user }, destroy }
      }, res, next);

      expect(destroy).to.have.been.calledOnce;
      expect(res.redirect).to.have.been.calledOnceWith(AUTH.ROUTE.LOGIN);
      expect(next).not.to.have.been.called;
    });

    it('should keep the session retryable when UserInfo is temporarily unavailable', async () => {
      userinfo.rejects(new Error('IDAM unavailable'));
      const user = await createOidcSessionUser(['prd-admin']);
      const destroy = sinon.stub();
      const res = createMockResponse();
      const next = createMockNextFunction();

      await successCallback({ isRefresh: true, session: { passport: { user }, destroy } }, res, next);

      expect(user.userinfo.roles).to.deep.equal([]);
      expect(user.rolesNeedRefresh).to.be.true;
      expect(destroy).not.to.have.been.called;
      expect(res.cookie).to.have.been.calledOnceWith('roles', [], { httpOnly: true });
      expect(next).to.have.been.calledOnceWithExactly();
    });

    it('should require sign-in if the Passport session has no subject', async () => {
      const user = await createOidcSessionUser(['prd-admin']);
      delete user.userinfo.sub;
      const destroy = sinon.stub().callsArg(0);
      const res = createMockResponse();
      const next = createMockNextFunction();

      await successCallback({ isRefresh: true, path: '/api/organisations', session: { passport: { user }, destroy } }, res, next);

      expect(userinfo).not.to.have.been.called;
      expect(destroy).to.have.been.calledOnce;
      expect(res.clearCookie).to.have.been.calledWith('ao-webapp', { httpOnly: true });
      expect(res.clearCookie).to.have.been.calledWith('roles', { httpOnly: true });
      expect(res.status).to.have.been.calledOnceWith(401);
      expect(res.cookie).not.to.have.been.called;
      expect(next).not.to.have.been.called;
    });

    it('should keep the replacement bearer from protected handlers until UserInfo verifies it', async () => {
      userinfo.onFirstCall().rejects(new Error('IDAM unavailable'));
      userinfo.onSecondCall().rejects(new Error('IDAM unavailable'));
      userinfo.resolves({ sub: 'user-1', roles: ['prd-admin'] });
      const refresh = sinon.stub().resolves({ access_token: 'refreshed-token' });
      const user = await createOidcSessionUser(['prd-admin', 'xui-approver-userdata']);
      user.tokenset.accessToken = 'expired-token';
      mockAxiosInstance.get.resolves({ data: { organisations: [] } });

      const OidcStrategy = oidc.constructor as new () => typeof oidc;
      const strategy = new OidcStrategy();
      strategy.on(AUTH.EVENT.AUTHENTICATE_SUCCESS, successCallback);
      sinon.stub(strategy, 'getClient').returns({ refresh } as unknown as ReturnType<typeof oidc.getClient>);
      sinon.stub(strategy, 'isTokenExpired').callsFake((token) => token === 'expired-token');

      const app = express();
      const passport = new Passport();
      passport.serializeUser((profile, done) => done(null, profile));
      passport.deserializeUser((profile: Express.User, done) => done(null, profile));
      app.use(session({ secret: 'refresh-verification-fixture', resave: false, saveUninitialized: false }));
      app.use(passport.initialize(), passport.session());
      app.post('/fixture/session', (req, res, next) => {
        req.logIn(user, (error) => {
          if (error) {
            return next(error);
          }
          res.sendStatus(204);
        });
      });
      app.use(strategy.keepAliveHandler, strategy.setHeaders);
      app.use('/api', routes);
      const server = app.listen(0, '127.0.0.1');

      try {
        await once(server, 'listening');
        const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
        const login = await fetch(`${baseUrl}/fixture/session`, { method: 'POST' });
        expect(login.status).to.equal(204);
        const cookie = login.headers.get('set-cookie').split(';', 1)[0];
        const options = { headers: { cookie } };

        const refreshResponse = await fetch(`${baseUrl}/api/organisations`, options);
        expect(refreshResponse.status).to.equal(503);
        expect(refreshResponse.headers.get('cache-control')).to.equal('private, no-store');
        expect(refresh).to.have.been.calledOnce;
        expect(userinfo).to.have.been.calledOnceWithExactly('refreshed-token');
        expect(httpStub).not.to.have.been.called;

        const detailsResponse = await fetch(`${baseUrl}/api/user/details`, options);
        expect(detailsResponse.status).to.equal(503);
        expect(userinfo).to.have.callCount(2);
        expect(httpStub).not.to.have.been.called;
        expect(mockAxiosInstance.get).not.to.have.been.called;

        const retryResponse = await fetch(`${baseUrl}/api/organisations`, options);
        expect(retryResponse.status).to.equal(200);
        expect(await retryResponse.json()).to.deep.equal([]);
        expect(retryResponse.headers.get('set-cookie')).to.match(/^roles=.*; HttpOnly$/);
        expect(userinfo).to.have.callCount(3);
        expect(refresh).to.have.been.calledOnce;
        expect(httpStub).to.have.been.calledOnce;
        expect(httpStub.firstCall.args[0].headers).to.include({
          Authorization: 'Bearer refreshed-token',
          'user-roles': 'prd-admin'
        });
        expect(mockAxiosInstance.get).to.have.been.calledOnce;
      } finally {
        await server[Symbol.asyncDispose]();
      }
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
