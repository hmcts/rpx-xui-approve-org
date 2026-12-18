import csrf from '@dr.pogodin/csurf';
import { AUTH, AuthOptions, fileStore, http as sdkHttp, oidc, redisStore, xuiNode } from '@hmcts/rpx-xui-node-lib';
import * as cookieParser from 'cookie-parser';
import * as express from 'express';
import * as session from 'express-session';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Issuer } from 'openid-client';
import { Passport } from 'passport';
import { expect } from '../test/shared/testSetup';
import 'mocha';
import * as sinon from 'sinon';
import { attach } from './index';
import { createLogout, guardPendingLogout } from './logout';
import type { SessionRoleUser } from './session-roles';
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

    function refreshRequest(user: SessionRoleUser) {
      const session = { id: 'current-session', passport: { user } };
      return {
        isRefresh: true,
        sessionID: session.id,
        session,
        sessionStore: { get: sinon.stub().callsArgWith(1, null, session) }
      };
    }

    it('should fetch current OIDC roles and write the cookie when the refresh response ends', async () => {
      userinfo.resolves({ sub: 'user-1', roles: ['prd-admin'] });
      sinon.stub(require('./session-write'), 'saveCurrentRoleSession').resolves('saved');
      const user = await createOidcSessionUser(['prd-admin', 'xui-approver-userdata']);
      const res = createMockResponse();
      const next = createMockNextFunction();

      const responseEnded = new Promise<void>((resolve) => {
        res.end = sinon.stub().callsFake(resolve);
      });
      await successCallback(refreshRequest(user), res, next);
      expect(res.cookie).not.to.have.been.called;
      res.end();
      await responseEnded;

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

      const request = refreshRequest(user);
      Object.assign(request.session, { destroy });
      const responseEnded = new Promise<void>((resolve) => {
        res.end = sinon.stub().callsFake(resolve);
      });
      await successCallback(request, res, next);
      res.end();
      await responseEnded;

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
      let store: session.Store;
      let setSession: sinon.SinonStub;
      let sessionDirectory: string;
      let sessionId: string;
      let baseUrl: string;
      let options: RequestInit;
      let refresh: sinon.SinonStub;
      let revokeToken: sinon.SinonStub;
      let loadAsset: sinon.SinonStub;
      const assetBody = 'const refreshFixture = true;\n'.repeat(4000);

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
        sessionDirectory = await mkdtemp(join(tmpdir(), 'ao-refresh-session-'));
        const sessionOptions = {
          name: 'ao-webapp',
          secret: 'refresh-verification-fixture',
          resave: false,
          saveUninitialized: false,
          cookie: { httpOnly: true, secure: false, maxAge: 1800000 }
        };
        store = fileStore.getStore({ ...sessionOptions, fileStoreOptions: { filePath: sessionDirectory } });
        const set = store.set.bind(store);
        setSession = sinon.stub(store, 'set').callsFake(set);
        app.use(cookieParser(sessionOptions.secret));
        app.use(session({ ...sessionOptions, store }));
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
        const authOptions: AuthOptions = {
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
          useCSRF: true
        };
        strategy.logout = createLogout(strategy, authOptions);
        app.use(strategy.configure(authOptions));
        app.use('/api', csrf(), routes);
        app.post('/api/fixture/csrf', (_req, res) => res.sendStatus(204));
        loadAsset = sinon.stub().resolves();
        app.use('/fixture-assets', async (_req, _res, next) => {
          await loadAsset();
          next();
        }, express.static(join(sessionDirectory, 'assets')));
        app.get('/fixture/stream/:headers', (req, res) => {
          if (req.params.headers === 'flushHeaders') {
            res.flushHeaders();
          } else {
            res.writeHead(200);
          }
          res.write('first chunk');
          res.end(' and last chunk');
        });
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
        if (sessionDirectory) {
          await rm(sessionDirectory, { recursive: true, force: true, maxRetries: 3 });
        }
      });

      type StoredSession = session.SessionData & { csrfSecret?: string; passport?: { user: SessionRoleUser } };

      function readStoredSession(): Promise<StoredSession | null | undefined> {
        return new Promise((resolve, reject) => {
          store.get(sessionId, (error, data) => {
            if (error && error.code !== 'ENOENT') {
              reject(error);
            } else {
              resolve(data);
            }
          });
        });
      }

      function writeStoredSession(data: StoredSession): Promise<void> {
        return new Promise((resolve, reject) => {
          store.set(sessionId, data, (error) => error ? reject(error) : resolve());
        });
      }

      async function leaveSessionPending(): Promise<void> {
        userinfo.onFirstCall().rejects(new Error('IDAM unavailable'));
        const response = await fetch(`${baseUrl}/api/user/details`, options);
        expect(response.status).to.equal(503);
        await response.text();
      }

      async function expectSessionDeleted(): Promise<void> {
        expect(await readStoredSession()).not.to.exist;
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
        expect(retryResponse.headers.getSetCookie().find((cookie) => cookie.startsWith('roles='))).to.match(/; HttpOnly$/);
        expect(userinfo).to.have.callCount(3);
        expect(refresh).to.have.been.calledOnce;
        expect(httpStub).to.have.been.calledOnce;
        expect(httpStub.firstCall.args[0].headers).to.include({
          Authorization: 'Bearer refreshed-token',
          'user-roles': 'prd-admin'
        });
        expect(mockAxiosInstance.get).to.have.been.calledOnce;
      });

      function pauseUserInfo(outcome: string[] | Error) {
        let release: () => void;
        const response = new Promise((resolve, reject) => {
          release = () => {
            if (outcome instanceof Error) {
              reject(outcome);
            } else {
              resolve({ sub: 'user-1', roles: outcome });
            }
          };
        });
        let markStarted: () => void;
        const started = new Promise<void>((resolve) => {
          markStarted = resolve;
        });
        return {
          started,
          release,
          lookup: () => {
            markStarted();
            return response;
          }
        };
      }

      it('should return a retryable error if UserInfo stalls on a protected request', async () => {
        const lateLookup = pauseUserInfo(['xui-approver-userdata']);
        userinfo.onFirstCall().callsFake(lateLookup.lookup);
        userinfo.resolves({ sub: 'user-1', roles: ['prd-admin'] });
        const timeout = AbortSignal.timeout.bind(AbortSignal);
        sinon.stub(AbortSignal, 'timeout').callThrough().withArgs(5000).callsFake(() => timeout(50));

        const first = fetch(`${baseUrl}/api/organisations`, { ...options, signal: timeout(1500) });
        await lateLookup.started;
        try {
          const unavailable = await first;
          expect(unavailable.status).to.equal(503);
          await unavailable.text();
          expect(mockAxiosInstance.get).not.to.have.been.called;
        } finally {
          lateLookup.release();
        }

        const recovered = await fetch(`${baseUrl}/api/user/details`, options);
        expect(recovered.status).to.equal(200);
        expect((await recovered.json()).roles).to.deep.equal(['prd-admin']);
      });

      for (const fails of [false, true]) {
        it(`should reuse the verified roles when a concurrent retry ${fails ? 'fails temporarily' : 'also succeeds'}`, async () => {
          await leaveSessionPending();

          const verifiedRoles = ['prd-admin', 'xui-approver-userdata'];
          const firstLookup = pauseUserInfo(verifiedRoles);
          const secondLookup = pauseUserInfo(fails ? new Error('IDAM unavailable') : ['prd-admin']);
          userinfo.onSecondCall().callsFake(firstLookup.lookup);
          userinfo.onThirdCall().callsFake(secondLookup.lookup);

          const firstRequest = fetch(`${baseUrl}/api/organisations`, options);
          await firstLookup.started;
          const approvalRequest = fetch(`${baseUrl}/api/user/details`, options);
          await secondLookup.started;
          try {
            firstLookup.release();
            const firstResponse = await firstRequest;
            expect(firstResponse.status).to.equal(200);
            await firstResponse.json();
            const stored = await readStoredSession();
            stored.csrfSecret = 'concurrent-csrf-secret';
            await writeStoredSession(stored);
          } finally {
            secondLookup.release();
          }

          const approvalResponse = await approvalRequest;
          expect(approvalResponse.status).to.equal(200);
          expect((await approvalResponse.json()).roles).to.deep.equal(verifiedRoles);
          const xsrfCookie = approvalResponse.headers.getSetCookie().find((cookie) => cookie.startsWith('XSRF-TOKEN='));
          const xsrfToken = decodeURIComponent(xsrfCookie.split(';')[0].slice('XSRF-TOKEN='.length));
          const headers = new Headers(options.headers);
          headers.set('x-xsrf-token', xsrfToken);
          const csrfResponse = await fetch(`${baseUrl}/api/fixture/csrf`, { ...options, method: 'POST', headers });
          expect(csrfResponse.status).to.equal(204);
          const subsequentResponse = await fetch(`${baseUrl}/api/user/details`, options);
          expect((await subsequentResponse.json()).roles).to.deep.equal(verifiedRoles);
          expect(userinfo).to.have.callCount(3);
        });
      }

      it('should reject a pending role lookup once the stored token has changed', async () => {
        await leaveSessionPending();

        const lookup = pauseUserInfo(['prd-admin']);
        userinfo.onSecondCall().callsFake(lookup.lookup);
        const protectedRequest = fetch(`${baseUrl}/api/user/details`, options);
        await lookup.started;
        try {
          const stored = await readStoredSession();
          stored.passport.user.tokenset.accessToken = 'superseding-token';
          delete stored.passport.user.rolesNeedRefresh;
          await writeStoredSession(stored);
        } finally {
          lookup.release();
        }

        const response = await protectedRequest;
        expect(response.status).to.equal(503);
        expect((await readStoredSession()).passport.user.tokenset.accessToken).to.equal('superseding-token');
        expect(response.headers.getSetCookie().some((cookie) => cookie.startsWith('roles='))).to.equal(false);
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
          expect(protectedResponse.headers.getSetCookie().some((cookie) => /^(ao-webapp|roles)=/.test(cookie))).to.equal(false);
          expect(httpStub).not.to.have.been.called;
        });
      }

      it('should discard CSRF changes when logout finishes before a failed retry', async () => {
        await leaveSessionPending();
        const stored = await readStoredSession();
        delete stored.csrfSecret;
        await writeStoredSession(stored);

        const lookup = pauseUserInfo(new Error('IDAM unavailable'));
        userinfo.onSecondCall().callsFake(lookup.lookup);
        const protectedRequest = fetch(`${baseUrl}/api/user/details`, options);
        await lookup.started;
        try {
          const response = await fetch(`${baseUrl}${AUTH.ROUTE.LOGOUT}?noredirect=true`, options);
          expect(response.status).to.equal(200);
          await response.json();
        } finally {
          lookup.release();
        }

        const response = await protectedRequest;
        await response.text();
        await expectSessionDeleted();
        expect(response.status).to.equal(401);
      });

      function pauseOrganisationResponse() {
        const organisations = { data: { organisations: [] } };
        let finish: (value: typeof organisations) => void;
        const response = new Promise<typeof organisations>((resolve) => {
          finish = resolve;
        });
        const started = new Promise<void>((resolve) => {
          mockAxiosInstance.get.callsFake(() => {
            resolve();
            return response;
          });
        });
        return { started, release: () => finish(organisations) };
      }

      for (const retry of [false, true]) {
        it(`should leave the roles cookie cleared after a delayed ${retry ? 'recovery' : 'refresh'} response`, async () => {
          if (retry) {
            await leaveSessionPending();
          }
          userinfo.resolves({ sub: 'user-1', roles: ['prd-admin'] });
          const downstream = pauseOrganisationResponse();
          const protectedRequest = fetch(`${baseUrl}/api/organisations`, options);
          await downstream.started;
          try {
            const logoutResponse = await fetch(`${baseUrl}${AUTH.ROUTE.LOGOUT}?noredirect=true`, options);
            expect(logoutResponse.status).to.equal(200);
            expect(await logoutResponse.json()).to.deep.equal({ message: 'You have been logged out!' });
            expect(logoutResponse.headers.getSetCookie().some((cookie) => cookie.startsWith('roles=;'))).to.equal(true);
            httpStub.firstCall.args[0].session.csrfSecret = 'updated-csrf-secret';
          } finally {
            downstream.release();
          }

          const response = await protectedRequest;
          expect(response.status).to.equal(200);
          expect(await response.json()).to.deep.equal([]);
          expect(response.headers.getSetCookie().some((cookie) => cookie.startsWith('roles='))).to.equal(false);
          await expectSessionDeleted();
        });
      }

      function streamedRequestOptions() {
        const headers = new Headers(options.headers);
        headers.set('connection', 'close');
        return { ...options, headers };
      }

      async function createAsset(): Promise<void> {
        const directory = join(sessionDirectory, 'assets');
        await mkdir(directory);
        await writeFile(join(directory, 'refresh.js'), assetBody);
      }

      it('should replace the configured roles cookie on the first streamed asset after token expiry', async () => {
        await createAsset();
        userinfo.resolves({ sub: 'user-1', roles: ['prd-admin'] });
        const cookieName = 'configured-roles';
        configMock.getConfigValue.withArgs('cookies.roles').returns(cookieName);
        const assetOptions = streamedRequestOptions();
        assetOptions.headers.set('cookie', `${assetOptions.headers.get('cookie')}; ${cookieName}=legacy-roles`);

        const response = await fetch(`${baseUrl}/fixture-assets/refresh.js`, assetOptions);

        expect(response.status).to.equal(200);
        expect(await response.text()).to.equal(assetBody);
        const cookie = response.headers.getSetCookie().find((header) => header.startsWith(`${cookieName}=`));
        expect(cookie).to.be.a('string');
        const [value, ...attributes] = cookie.split('; ');
        expect(decodeURIComponent(value)).to.equal(`${cookieName}=j:["prd-admin"]`);
        expect(attributes).to.include.members(['Path=/', 'HttpOnly']);
        expect(response.headers.get('cache-control')).to.equal('private, no-store');
        expect(refresh).to.have.been.calledOnce;
      });

      for (const method of ['flushHeaders', 'writeHead']) {
        it(`should set the roles cookie when a stream uses ${method} to commit headers`, async () => {
          userinfo.resolves({ sub: 'user-1', roles: ['prd-admin'] });

          const response = await fetch(`${baseUrl}/fixture/stream/${method}`, streamedRequestOptions());

          expect(await response.text()).to.equal('first chunk and last chunk');
          expect(response.headers.getSetCookie().find((cookie) => cookie.startsWith('roles='))).to.match(/; HttpOnly$/);
        });
      }

      it('should leave the roles cookie cleared when a streamed asset starts after logout', async () => {
        await createAsset();
        userinfo.resolves({ sub: 'user-1', roles: ['prd-admin'] });
        let releaseAsset: () => void;
        const waitForLogout = new Promise<void>((resolve) => {
          releaseAsset = resolve;
        });
        const assetStarted = new Promise<void>((resolve) => {
          loadAsset.callsFake(() => {
            resolve();
            return waitForLogout;
          });
        });

        const request = fetch(`${baseUrl}/fixture-assets/refresh.js`, streamedRequestOptions());
        await assetStarted;
        try {
          const logout = await fetch(`${baseUrl}${AUTH.ROUTE.LOGOUT}?noredirect=true`, options);
          expect(logout.status).to.equal(200);
          expect(await logout.json()).to.deep.equal({ message: 'You have been logged out!' });
          expect(logout.headers.getSetCookie().some((cookie) => cookie.startsWith('roles=;'))).to.equal(true);
        } finally {
          releaseAsset();
        }

        const response = await request;
        expect(response.status).to.equal(200);
        expect(await response.text()).to.equal(assetBody);
        expect(response.headers.getSetCookie().some((cookie) => cookie.startsWith('roles='))).to.equal(false);
        await expectSessionDeleted();
      });

      it('should finish the response without a roles cookie if the final session check stalls', async () => {
        await leaveSessionPending();
        userinfo.resolves({ sub: 'user-1', roles: ['prd-admin'] });
        const downstream = pauseOrganisationResponse();
        const timeout = AbortSignal.timeout.bind(AbortSignal);
        const protectedRequest = fetch(`${baseUrl}/api/organisations`, { ...options, signal: timeout(1500) });
        await downstream.started;
        const getSession = sinon.stub(store, 'get');
        sinon.stub(AbortSignal, 'timeout').callThrough().withArgs(1000).callsFake(() => timeout(50));
        downstream.release();

        const response = await protectedRequest;
        expect(response.status).to.equal(200);
        expect(await response.json()).to.deep.equal([]);
        expect(response.headers.getSetCookie().some((cookie) => cookie.startsWith('roles='))).to.equal(false);
        expect(getSession).to.have.been.calledOnceWith(sessionId);

        getSession.restore();
        expect((await readStoredSession()).passport.user.userinfo.roles).to.deep.equal(['prd-admin']);
      });

      async function expectLocalLogout(query: string, redirect: boolean, expectedRevocations: number = 0): Promise<void> {
        const response = await fetch(`${baseUrl}${AUTH.ROUTE.LOGOUT}${query}`, options);

        if (redirect) {
          expect(response.status).to.equal(302);
          expect(response.headers.get('location')).to.equal('/signed-out');
        } else {
          expect(response.status).to.equal(200);
          expect(await response.json()).to.deep.equal({ message: 'You have been logged out!' });
        }
        for (const name of ['ao-webapp', 'roles']) {
          const clearedCookie = response.headers.getSetCookie().find((cookie) => cookie.startsWith(`${name}=;`));
          expect(clearedCookie).to.include('Expires=Thu, 01 Jan 1970');
        }
        expect(revokeToken).to.have.callCount(expectedRevocations);
        await expectSessionDeleted();
      }

      const logoutModes = [
        { name: 'JSON', query: '?noredirect=true', redirect: false },
        { name: 'redirect', query: '', redirect: true }
      ];
      const revocationFailures = [
        { token: 'access', failedCall: 0 },
        { token: 'refresh', failedCall: 1 }
      ];

      for (const mode of logoutModes) {
        it(`should complete ${mode.name} logout when IDAM token refresh fails before UserInfo`, async () => {
          refresh.rejects(new Error('IDAM unavailable'));

          await expectLocalLogout(mode.query, mode.redirect);
          expect(userinfo).not.to.have.been.called;
        });

        it(`should complete ${mode.name} logout when IDAM token refresh stalls before UserInfo`, async () => {
          let completeRefresh: (value: object) => void;
          refresh.returns(new Promise((resolve) => {
            completeRefresh = resolve;
          }));
          const schedule = global.setTimeout;
          sinon.stub(global, 'setTimeout').callThrough().withArgs(sinon.match.func, 5000).callsFake((callback) => schedule(callback, 50));
          options.signal = AbortSignal.timeout(1500);

          try {
            await expectLocalLogout(mode.query, mode.redirect);
          } finally {
            completeRefresh({ access_token: 'late-access-token', refresh_token: 'late-refresh-token' });
          }
          await new Promise<void>((resolve) => setImmediate(resolve));

          expect(refresh).to.have.been.calledOnce;
          expect(userinfo).not.to.have.been.called;
          expect(revokeToken).not.to.have.been.called;
          await expectSessionDeleted();
        });

        it(`should complete ${mode.name} logout if UserInfo fails during refresh`, async () => {
          userinfo.rejects(new Error('IDAM unavailable'));

          await expectLocalLogout(mode.query, mode.redirect);

          expect(userinfo).to.have.been.calledOnceWith('refreshed-token');
        });

        it(`should complete ${mode.name} logout locally if UserInfo is still unavailable`, async () => {
          await leaveSessionPending();
          userinfo.rejects(new Error('IDAM unavailable'));

          await expectLocalLogout(mode.query, mode.redirect);

          expect(userinfo).to.have.been.calledTwice;
          expect(refresh).to.have.been.calledOnce;
        });

        for (const pending of [false, true]) {
          it(`should complete ${mode.name} logout when the role write fails ${pending ? 'during retry' : 'during refresh'}`, async () => {
            if (pending) {
              await leaveSessionPending();
            }
            userinfo.resolves({ sub: 'user-1', roles: ['prd-admin'] });

            const error = new Error('Role session write rejected');
            const write = 'client' in store
              ? sinon.stub((store as ReturnType<typeof redisStore.getStore>).client, 'eval').rejects(error)
              : setSession.withArgs(sessionId).callsFake((_id, _data, done) => done(error));
            write.resetHistory();

            await expectLocalLogout(mode.query, mode.redirect);

            expect(write).to.have.been.calledOnce;
          });

          it(`should complete ${mode.name} logout when UserInfo stalls ${pending ? 'during retry' : 'during refresh'}`, async () => {
            if (pending) {
              await leaveSessionPending();
            }

            let finishResponse: () => void;
            const idam = createServer((_req, res) => {
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.write('{"sub":"user-1",');
              finishResponse = () => res.end('"roles":["prd-admin"]}');
            });
            idam.listen(0, '127.0.0.1');
            await once(idam, 'listening');

            try {
              const idamUrl = `http://127.0.0.1:${(idam.address() as AddressInfo).port}`;
              const issuer = new Issuer({ issuer: idamUrl, userinfo_endpoint: `${idamUrl}/userinfo` });
              const idamClient = new issuer.Client({ client_id: 'ao-fixture' });
              let lookup: ReturnType<typeof idamClient.userinfo>;
              userinfo.callsFake((token: string) => {
                lookup = idamClient.userinfo(token);
                return lookup;
              });

              const timeout = AbortSignal.timeout.bind(AbortSignal);
              const deadline = sinon.stub(AbortSignal, 'timeout').callThrough().withArgs(5000).callsFake(() => timeout(250));
              options.signal = timeout(1500);

              await expectLocalLogout(mode.query, mode.redirect);
              expect(deadline).to.have.been.calledOnce;

              finishResponse();
              expect(await lookup).to.deep.equal({ sub: 'user-1', roles: ['prd-admin'] });
              expect(revokeToken).not.to.have.been.called;
              await expectSessionDeleted();
            } finally {
              const closing = idam[Symbol.asyncDispose]();
              idam.closeAllConnections();
              await closing;
            }
          });
        }

        it(`should complete ${mode.name} IDAM logout after pending verification recovers`, async () => {
          await leaveSessionPending();
          userinfo.resolves({ sub: 'user-1', roles: ['prd-admin'] });

          const response = await fetch(`${baseUrl}${AUTH.ROUTE.LOGOUT}${mode.query}`, options);

          if (mode.redirect) {
            expect(response.status).to.equal(302);
            const redirect = new URL(response.headers.get('location'));
            expect(`${redirect.origin}${redirect.pathname}`).to.equal('https://idam.example.test/endSession');
            expect(redirect.searchParams.get('id_token_hint')).to.equal('refreshed-id-token');
          } else {
            expect(response.status).to.equal(200);
            expect(await response.json()).to.deep.equal({ message: 'You have been logged out!' });
          }
          expect(userinfo).to.have.been.calledTwice;
          expect(userinfo.secondCall.args).to.deep.equal(['refreshed-token']);
          expect(refresh).to.have.been.calledOnce;
          expect(revokeToken.getCalls().map(({ args }) => args[0])).to.deep.equal([
            'https://idam.example.test/session/refreshed-token',
            'https://idam.example.test/session/refreshed-refresh-token'
          ]);
          await expectSessionDeleted();
        });

        for (const { token, failedCall } of revocationFailures) {
          it(`should complete ${mode.name} logout if IDAM cannot revoke the ${token} token after verification recovers`, async () => {
            await leaveSessionPending();
            userinfo.resolves({ sub: 'user-1', roles: ['prd-admin'] });
            revokeToken.onCall(failedCall).rejects(new Error('IDAM revocation unavailable'));

            await expectLocalLogout(mode.query, mode.redirect, 2);
          });

          it(`should complete ${mode.name} logout if IDAM stalls while revoking the ${token} token`, async () => {
            await leaveSessionPending();
            userinfo.resolves({ sub: 'user-1', roles: ['prd-admin'] });

            const requestReceived = sinon.spy();
            const idam = createServer(requestReceived);
            idam.listen(0, '127.0.0.1');
            await once(idam, 'listening');

            try {
              const idamUrl = `http://127.0.0.1:${(idam.address() as AddressInfo).port}`;
              revokeToken.onCall(failedCall).callsFake((_url, config) => sdkHttp.request({
                ...config, url: idamUrl, method: 'delete', proxy: false
              }));

              // Keep the test short while exercising cancellation of an actual HTTP request.
              const timeout = AbortSignal.timeout.bind(AbortSignal);
              const deadline = sinon.stub(AbortSignal, 'timeout').callThrough().withArgs(5000).callsFake(() => timeout(250));
              options.signal = timeout(1500);

              await expectLocalLogout(mode.query, mode.redirect, failedCall + 1);

              expect(requestReceived).to.have.been.calledOnce;
              const signal = revokeToken.firstCall.args[1].signal;
              expect(signal).to.equal(deadline.lastCall.returnValue);
              expect(signal.aborted).to.equal(true);
              expect(revokeToken.getCalls().every(({ args }) => args[1].signal === signal)).to.equal(true);
            } finally {
              const closing = idam[Symbol.asyncDispose]();
              idam.closeAllConnections();
              await closing;
            }
          });
        }

        it(`should complete ${mode.name} logout if UserInfo returns a different subject`, async () => {
          userinfo.resolves({ sub: 'another-user', roles: ['prd-admin'] });

          await expectLocalLogout(mode.query, mode.redirect);

          expect(userinfo).to.have.been.calledOnceWith('refreshed-token');
        });
      }

      it('should stay signed out if another logout finishes while pending verification recovers', async () => {
        await leaveSessionPending();
        const lookup = pauseUserInfo(['prd-admin']);
        userinfo.onSecondCall().callsFake(lookup.lookup);
        userinfo.onThirdCall().rejects(new Error('IDAM unavailable'));

        const waitingLogout = fetch(`${baseUrl}${AUTH.ROUTE.LOGOUT}?noredirect=true`, options);
        await lookup.started;
        try {
          await expectLocalLogout('?noredirect=true', false);
        } finally {
          lookup.release();
        }

        const response = await waitingLogout;
        expect(response.status).to.equal(200);
        expect(await response.json()).to.deep.equal({ message: 'You have been logged out!' });
        expect(revokeToken).not.to.have.been.called;
        await expectSessionDeleted();
      });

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
