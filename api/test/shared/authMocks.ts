import { AUTH, oidc } from '@hmcts/rpx-xui-node-lib';
import * as sinon from 'sinon';
import type { SessionRoleUser } from '../../auth/session-roles';
import { EnhancedRequest } from '../../models/enhanced-request.interface';
import { MockAxiosInstance, createMockAxiosInstance } from './httpMocks';

export interface MockEnhancedRequest extends Partial<EnhancedRequest> {
  session?: {
    passport?: {
      user?: {
        userinfo?: {
          roles?: string[];
        };
      };
    };
  };
  headers?: {
    Authorization?: string;
    ServiceAuthorization?: string;
    'user-roles'?: string[];
  };
  http?: MockAxiosInstance;
  isRefresh?: boolean;
}

export const createMockEnhancedRequest = (overrides: Partial<MockEnhancedRequest> = {}): MockEnhancedRequest => ({
  session: {
    passport: {
      user: {
        userinfo: { roles: ['test-role'] }
      }
    }
  },
  headers: {
    'Authorization': 'Bearer test-token',
    'ServiceAuthorization': 'Bearer s2s-token',
    'user-roles': ['test-role']
  },
  http: createMockAxiosInstance(),
  isRefresh: false,
  ...overrides
});

export function createOidcSessionUser(roles: string[]): Promise<SessionRoleUser> {
  const tokenSet = { access_token: 'refreshed-token' } as Parameters<typeof oidc.verify>[0];
  const userinfo = { sub: 'user-1', uid: 'user@example.com', roles };

  return new Promise((resolve, reject) => {
    oidc.verify(tokenSet, userinfo, (error, user) => {
      if (error) {
        reject(error);
        return;
      }
      oidc.emitIfListenersExist(AUTH.EVENT.SERIALIZE_USER, user, (serializationError, serializedUser) => {
        if (serializationError) {
          reject(serializationError);
          return;
        }
        resolve(JSON.parse(JSON.stringify(serializedUser)));
      });
    });
  });
}

export const createMockResponse = () => ({
  locals: {},
  clearCookie: sinon.stub().returnsThis(),
  set: sinon.stub().returnsThis(),
  status: sinon.stub().returnsThis(),
  send: sinon.stub().returnsThis(),
  json: sinon.stub().returnsThis(),
  redirect: sinon.stub().returnsThis(),
  cookie: sinon.stub().returnsThis(),
  end: sinon.stub().returnsThis()
});

export const createMockNextFunction = () => sinon.stub();

export const createAuthMocks = () => ({
  req: createMockEnhancedRequest(),
  res: createMockResponse(),
  next: createMockNextFunction()
});
