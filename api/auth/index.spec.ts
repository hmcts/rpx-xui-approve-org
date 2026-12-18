import { AUTH, http as sdkHttp, oidc, xuiNode } from '@hmcts/rpx-xui-node-lib';
import * as express from 'express';
import * as session from 'express-session';
import { once } from 'node:events';
import { Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { Passport } from 'passport';
import { expect } from '../test/shared/testSetup';
import 'mocha';
import * as sinon from 'sinon';
import { attach } from './index';
import { guardPendingLogout } from './logout';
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
      sinon.stub(require('./session-write'), 'saveCurrentRoleSession').resolves('saved');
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
      sinon.stub(require('./session-write'), 'saveCurrentRoleSession').resolves('saved');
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

    describe('OIDC refresh routes', () => {
      let server: Server;
      let store: session.MemoryStore;
      let sessionId: string;
      let baseUrl: string;
      let options: RequestInit;
      let refresh: sinon.SinonStub;
      let revokeToken: sinon.SinonStub;

      beforeEach(async () => {
        refresh = sinon.stub().resolves({
          access_token: 'refreshed-token',
          refresh_token: 'refreshed-refresh-token',
          id_token: 'refreshed-id-token'
        });
        revokeToken = sinon.stub(sdkHttp, 'delete').resolves({ status: 200 });
        const user = await createOidcSessionUser(['prd-admin', 'xui-approver-userdata']);
        Object.assign(user.tokenset, { accessToken: 'expired-token', refreshToken: 'previous-refresh-token' });
        mockAxiosInstance.get.resolves({ data: { organisations: [] } });

        const OidcStrategy = oidc.constructor as new () => typeof oidc;
        const strategy = new OidcStrategy();
        strategy.keepAliveHandler = guardPendingLogout(strategy.keepAliveHandler);
        strategy.on(AUTH.EVENT.AUTHENTICATE_SUCCESS, successCallback);
        sinon.stub(strategy, 'getClient').returns({ refresh } as unknown as ReturnType<typeof oidc.getClient>);
        sinon.stub(strategy, 'isTokenExpired').callsFake((token) => token === 'expired-token');
        sinon.stub(strategy, 'initialiseStrategy').resolves();

        const app = express();
        const passport = new Passport();
        passport.serializeUser((profile, done) => done(null, profile));
        passport.deserializeUser((profile: Express.User, done) => done(null, profile));
        store = new session.MemoryStore();
        app.use(session({ store, name: 'ao-webapp', secret: 'refresh-verification-fixture', resave: false, saveUninitialized: false }));
        app.use(passport.initialize(), passport.session());
        app.post('/fixture/session', (req, res, next) => {
          req.logIn(user, (error) => {
            if (error) {
              return next(error);
            }
            sessionId = req.sessionID;
            res.sendStatus(204);
          });
        });

        // Use the SDK's routes with an isolated Passport instance and a stubbed IDAM client.
        sinon.stub(strategy, 'serializeUser');
        sinon.stub(strategy, 'deserializeUser');
        sinon.stub(strategy, 'initializePassport');
        sinon.stub(strategy, 'initializeSession');
        app.use(strategy.configure({
          authorizationURL: 'https://idam.example.test/authorize',
          tokenURL: 'https://idam.example.test/token',
          clientID: 'ao-fixture',
          clientSecret: 'fixture-secret',
          callbackURL: 'https://ao.example.test/oauth2/callback',
          scope: 'openid profile roles',
          discoveryEndpoint: 'https://idam.example.test/.well-known/openid-configuration',
          issuerURL: 'https://idam.example.test',
          responseTypes: ['code'],
          tokenEndpointAuthMethod: 'client_secret_post',
          logoutURL: 'https://idam.example.test',
          ssoLogoutURL: 'https://idam.example.test/endSession',
          useRoutes: true,
          useCSRF: false
        }));
        app.use('/api', routes);
        server = app.listen(0, '127.0.0.1');
        await once(server, 'listening');
        baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
        const login = await fetch(`${baseUrl}/fixture/session`, { method: 'POST' });
        expect(login.status).to.equal(204);
        const cookie = login.headers.get('set-cookie').split(';', 1)[0];
        options = { headers: { cookie }, redirect: 'manual' };
      });

      afterEach(async () => {
        await server?.[Symbol.asyncDispose]();
      });

      async function expectSessionDeleted(): Promise<void> {
        const storedSession = await new Promise((resolve, reject) => {
          store.get(sessionId, (error, data) => error ? reject(error) : resolve(data));
        });
        expect(storedSession).not.to.exist;
        const authResponse = await fetch(`${baseUrl}${AUTH.ROUTE.DEFAULT_AUTH_ROUTE}`, options);
        expect(await authResponse.json()).to.equal(false);
      }

      it('should keep the replacement bearer from protected handlers until UserInfo verifies it', async () => {
        userinfo.onFirstCall().rejects(new Error('IDAM unavailable'));
        userinfo.onSecondCall().rejects(new Error('IDAM unavailable'));
        userinfo.resolves({ sub: 'user-1', roles: ['prd-admin'] });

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
      });

      for (const retry of [false, true]) {
        it(`should keep the session deleted when logout finishes during ${retry ? 'a retry' : 'the initial role lookup'}`, async () => {
          if (retry) {
            userinfo.rejects(new Error('IDAM unavailable'));
            const pending = await fetch(`${baseUrl}/api/user/details`, options);
            expect(pending.status).to.equal(503);
            userinfo.resetHistory();
          }

          const profile = { sub: 'user-1', roles: ['prd-admin'] };
          let releaseUserInfo: (value: typeof profile) => void;
          const response = new Promise<typeof profile>((resolve) => {
            releaseUserInfo = resolve;
          });
          const lookupStarted = new Promise<void>((resolve) => {
            userinfo.onFirstCall().callsFake(() => {
              resolve();
              return response;
            });
          });
          userinfo.resolves(profile);

          const protectedRequest = fetch(`${baseUrl}/api/organisations`, options);
          await lookupStarted;
          try {
            const logoutResponse = await fetch(`${baseUrl}${AUTH.ROUTE.LOGOUT}?noredirect=true`, options);
            expect(logoutResponse.status).to.equal(200);
            expect(await logoutResponse.json()).to.deep.equal({ message: 'You have been logged out!' });
          } finally {
            releaseUserInfo(profile);
          }

          const protectedResponse = await protectedRequest;
          await expectSessionDeleted();
          expect(protectedResponse.status).to.equal(401);
          expect(protectedResponse.headers.has('set-cookie')).to.equal(false);
          expect(httpStub).not.to.have.been.called;
        });
      }

      it('should skip a later session save if logout completes after role verification', async () => {
        userinfo.resolves({ sub: 'user-1', roles: ['prd-admin'] });
        const organisations = { data: { organisations: [] } };
        let finishDownstream: (value: typeof organisations) => void;
        const downstreamResponse = new Promise<typeof organisations>((resolve) => {
          finishDownstream = resolve;
        });
        const downstreamStarted = new Promise<void>((resolve) => {
          mockAxiosInstance.get.callsFake(() => {
            resolve();
            return downstreamResponse;
          });
        });

        const protectedRequest = fetch(`${baseUrl}/api/organisations`, options);
        await downstreamStarted;
        try {
          const logoutResponse = await fetch(`${baseUrl}${AUTH.ROUTE.LOGOUT}?noredirect=true`, options);
          expect(logoutResponse.status).to.equal(200);
          httpStub.firstCall.args[0].session.csrfSecret = 'updated-csrf-secret';
        } finally {
          finishDownstream(organisations);
        }

        expect((await protectedRequest).status).to.equal(200);
        await expectSessionDeleted();
      });

      async function expectLocalLogout(query: string, redirect: boolean): Promise<void> {
        const response = await fetch(`${baseUrl}${AUTH.ROUTE.LOGOUT}${query}`, options);

        if (redirect) {
          expect(response.status).to.equal(302);
          expect(response.headers.get('location')).to.equal('/signed-out');
        } else {
          expect(response.status).to.equal(200);
          expect(await response.json()).to.deep.equal({ message: 'You have been logged out!' });
        }
        expect(response.headers.getSetCookie()).to.have.length(2);
        expect(response.headers.get('set-cookie')).to.include('ao-webapp=;');
        expect(response.headers.get('set-cookie')).to.include('roles=;');
        expect(revokeToken).not.to.have.been.called;
        const authResponse = await fetch(`${baseUrl}${AUTH.ROUTE.DEFAULT_AUTH_ROUTE}`, options);
        expect(await authResponse.json()).to.equal(false);
      }

      const logoutModes = [
        { name: 'JSON', query: '?noredirect=true', redirect: false },
        { name: 'redirect', query: '', redirect: true }
      ];
      for (const mode of logoutModes) {
        it(`should complete ${mode.name} logout if UserInfo fails during refresh`, async () => {
          userinfo.rejects(new Error('IDAM unavailable'));

          await expectLocalLogout(mode.query, mode.redirect);

          expect(userinfo).to.have.been.calledOnceWith('refreshed-token');
        });

        it(`should complete ${mode.name} logout when a previous request left verification pending`, async () => {
          userinfo.rejects(new Error('IDAM unavailable'));
          const failure = await fetch(`${baseUrl}/api/organisations`, options);
          expect(failure.status).to.equal(503);

          await expectLocalLogout(mode.query, mode.redirect);

          expect(userinfo).to.have.been.calledOnce;
          expect(refresh).to.have.been.calledOnce;
        });

        it(`should complete ${mode.name} logout if UserInfo returns a different subject`, async () => {
          userinfo.resolves({ sub: 'another-user', roles: ['prd-admin'] });

          await expectLocalLogout(mode.query, mode.redirect);

          expect(userinfo).to.have.been.calledOnceWith('refreshed-token');
        });
      }

      it('should revoke the refreshed tokens and use SSO logout after verifying the subject', async () => {
        userinfo.resolves({ sub: 'user-1', roles: ['prd-admin'] });

        const response = await fetch(`${baseUrl}${AUTH.ROUTE.LOGOUT}`, options);

        expect(response.status).to.equal(302);
        const redirect = new URL(response.headers.get('location'));
        expect(`${redirect.origin}${redirect.pathname}`).to.equal('https://idam.example.test/endSession');
        expect(redirect.searchParams.get('id_token_hint')).to.equal('refreshed-id-token');
        expect(revokeToken).to.have.been.calledTwice;
        expect(revokeToken.firstCall.args[0]).to.equal('https://idam.example.test/session/refreshed-token');
        expect(revokeToken.secondCall.args[0]).to.equal('https://idam.example.test/session/refreshed-refresh-token');
      });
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
