import { HttpErrorResponse, provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { RoleService } from '@hmcts/rpx-xui-common-lib';
import { provideMockActions } from '@ngrx/effects/testing';
import { StoreModule } from '@ngrx/store';
import { cold, hot } from 'jasmine-marbles';
import { of, throwError } from 'rxjs';
import { SessionStorageService } from '../../../shared/services/session-storage.service';
import { LogOutKeepAliveService } from '../../services/keep-alive/keep-alive.service';
import { UserService } from '../../services/user-service/user.service';
import { AddGlobalError, GetUserDetails, GetUserDetailsFailure, GetUserDetailsSuccess, Go, KeepAlive, Logout, SignedOut, SignedOutSuccess } from '../actions';
import * as fromAppEffects from './app.effects';

describe('App Effects', () => {
  let actions$;
  let effects: fromAppEffects.AppEffects;
  let setRoles: jasmine.Spy;
  const mockKeepAliveService = jasmine.createSpyObj('mockKeepAliveService', ['heartBeat', 'logOut']);
  const mockUserService = jasmine.createSpyObj('mockUserService', ['getUserDetails']);
  const mockSessionStorageService = jasmine.createSpyObj('mockSessionStorageService', ['setItem']);

  beforeEach(() => {
    mockSessionStorageService.setItem.calls.reset();
    mockSessionStorageService.setItem.and.stub();
    mockUserService.getUserDetails.calls.reset();
    TestBed.configureTestingModule({
      imports: [StoreModule.forRoot({})],
      providers: [
        fromAppEffects.AppEffects,
        provideMockActions(() => actions$),
        { provide: LogOutKeepAliveService, useValue: mockKeepAliveService },
        { provide: UserService, useValue: mockUserService },
        { provide: SessionStorageService, useValue: mockSessionStorageService },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting()
      ]
    });
    effects = TestBed.inject(fromAppEffects.AppEffects);
    setRoles = spyOnProperty(TestBed.inject(RoleService), 'roles', 'set');
  });

  describe('addGlobalErrorEffect$', () => {
    it('should trigger router action', () => {
      const action = new AddGlobalError({
        header: '',
        errors: []
      });
      const completion = new Go({
        path: ['/service-down']
      });
      actions$ = hot('-a', { a: action });
      const expected = cold('-b', { b: completion });
      expect(effects.addGlobalErrorEffect$).toBeObservable(expected);
    });
  });

  describe('logout$', () => {
    it('should logout out', () => {
      const action = new Logout();
      const completion = '/api/logout';
      actions$ = hot('-a', { a: action });
      cold('-b', { b: completion });
      expect(effects.logout$).toBeTruthy();
    });
  });

  describe('signout$', () => {
    it('should sign out', () => {
      const action = new SignedOut();
      actions$ = hot('-a', { a: action });
      expect(effects.sigout$).toBeTruthy();
    });
  });

  describe('signedOutSuccess$', () => {
    it('should sign out successfully', () => {
      const action = new SignedOutSuccess();
      const completion = new Go({
        path: ['/signed-out']
      });
      actions$ = hot('-a', { a: action });
      const expected = cold('-b', { b: completion });
      expect(effects.signedOutSuccess$).toBeObservable(expected);
      expect(setRoles).toHaveBeenCalledOnceWith([]);
    });
  });

  describe('get users$', () => {
    const payload = {
      email: 'puisuperuser@mailnesia.com',
      orgId: '1',
      roles: [
        'pui-case-manager',
        'pui-user-manager',
        'pui-finance-manager',
        'pui-organisation-manager'
      ],
      userId: '5b9639a7-49a5-4c85-9e17-bf55186c8afa'
    };

    it('should give success', () => {
      mockUserService.getUserDetails.and.returnValue(of(payload));
      const action = new GetUserDetails();
      const completion = new GetUserDetailsSuccess(payload);
      actions$ = hot('-a', { a: action });
      const expected = cold('-b', { b: completion });
      expect(effects.getUser$).toBeObservable(expected);
      expect(mockSessionStorageService.setItem).not.toHaveBeenCalled();
      expect(setRoles).toHaveBeenCalledOnceWith(payload.roles);
    });

    it('should use the same request for keepalive and overlapping role checks', () => {
      mockUserService.getUserDetails.and.returnValue(cold('---u|', { u: payload }));
      actions$ = hot('-ab', { a: new KeepAlive(), b: new GetUserDetails() });

      expect(effects.getUser$).toBeObservable(cold('----u', { u: new GetUserDetailsSuccess(payload) }));
      expect(mockUserService.getUserDetails).toHaveBeenCalledTimes(1);
      expect(mockKeepAliveService.heartBeat).not.toHaveBeenCalled();
    });

    it('should discard a pending role response when the session signs out', () => {
      mockUserService.getUserDetails.and.returnValue(cold('---u|', { u: payload }));
      actions$ = hot('-ab', { a: new GetUserDetails(), b: new SignedOutSuccess() });

      expect(effects.getUser$).toBeObservable(cold('-----'));
      expect(setRoles).not.toHaveBeenCalled();
    });

    it('should continue publishing user details when optional logging storage is unavailable', () => {
      mockSessionStorageService.setItem.and.throwError('Storage unavailable');
      const success = new GetUserDetailsSuccess(payload);
      actions$ = hot('-a-a', { a: success });

      expect(effects.storeUserDetailsForLogging$).toBeObservable(cold('-a-a', { a: success }));
      expect(mockSessionStorageService.setItem).toHaveBeenCalledTimes(2);
      expect(setRoles).not.toHaveBeenCalled();
    });

    it('should give error', () => {
      mockUserService.getUserDetails.and.returnValue(throwError(() => new HttpErrorResponse({})));
      const action = new GetUserDetails();
      const completion = new GetUserDetailsFailure(new HttpErrorResponse({}));
      actions$ = hot('-a', { a: action });
      const expected = cold('-b', { b: completion });
      expect(effects.getUser$).toBeObservable(expected);
      expect(setRoles).toHaveBeenCalledOnceWith([]);
    });
  });
});
