import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, UrlTree } from '@angular/router';
import { RoleService } from '@hmcts/rpx-xui-common-lib';
import { EffectsModule } from '@ngrx/effects';
import { Store, StoreModule } from '@ngrx/store';
import { firstValueFrom, of, Subject, throwError } from 'rxjs';
import { LogOutKeepAliveService } from '../../app/services/keep-alive/keep-alive.service';
import { UserService } from '../../app/services/user-service/user.service';
import { AppEffects, GetUserDetails, KeepAlive, reducers, State } from '../../app/store';
import { UserInterface } from '../../models/user.model';
import { AuthService } from '../../services/auth/auth.service';
import { SessionStorageService } from '../../shared/services/session-storage.service';
import { UserApprovalGuard } from './users-approval.guard';

describe('UserApprovalGuard', () => {
  let roleService: RoleService;
  let guard: UserApprovalGuard;
  let authService: jasmine.SpyObj<AuthService>;
  let userService: jasmine.SpyObj<UserService>;
  let store: Store<State>;
  let router: Router;
  const approver = { email: 'test@example.com', userId: 'id', orgId: 'org', roles: ['prd-admin', 'xui-approver-userdata'] };

  beforeEach(() => {
    authService = jasmine.createSpyObj('AuthService', ['loginRedirect']);
    userService = jasmine.createSpyObj('UserService', ['getUserDetails']);
    TestBed.configureTestingModule({
      imports: [StoreModule.forRoot(reducers), EffectsModule.forRoot([AppEffects])],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: authService },
        { provide: UserService, useValue: userService },
        { provide: LogOutKeepAliveService, useValue: {} },
        { provide: SessionStorageService, useValue: { setItem: () => {} } }
      ]
    });

    store = TestBed.inject(Store);
    roleService = TestBed.inject(RoleService);
    guard = TestBed.inject(UserApprovalGuard);
    router = TestBed.inject(Router);
  });

  it('should use the in-flight startup request for approval and keepalive', async () => {
    const response = new Subject<UserInterface>();
    userService.getUserDetails.and.returnValue(response);

    store.dispatch(new GetUserDetails());
    const decision = firstValueFrom(guard.canActivate());
    store.dispatch(new KeepAlive());
    expect(userService.getUserDetails).toHaveBeenCalledTimes(1);

    response.next(approver);
    response.complete();
    expect(await decision).toBeTrue();
  });

  it('should check each approval visit against current roles and update the shared role snapshot', async () => {
    const updated = { ...approver, roles: ['prd-admin'] };
    userService.getUserDetails.and.returnValues(of(approver), of(updated));

    expect(await firstValueFrom(guard.canActivate())).toBeTrue();
    const result = await firstValueFrom(guard.canActivate());

    expect(router.serializeUrl(result as UrlTree)).toBe('/pending-organisations');
    expect(await firstValueFrom(roleService.roles$)).toEqual(updated.roles);
    expect(userService.getUserDetails).toHaveBeenCalledTimes(2);
  });

  it('should use the shared roles for displaying approval controls', async () => {
    roleService.roles = ['xui-approver-userdata-extra'];
    expect(await firstValueFrom(guard.isUserApprovalRole())).toBeFalse();

    roleService.roles = approver.roles;
    expect(await firstValueFrom(guard.isUserApprovalRole())).toBeTrue();
    expect(userService.getUserDetails).not.toHaveBeenCalled();
  });

  it('should preserve login redirection for expired sessions', async () => {
    userService.getUserDetails.and.returnValue(throwError(() => new HttpErrorResponse({ status: 401 })));

    expect(await firstValueFrom(guard.canActivate())).toBeFalse();
    expect(authService.loginRedirect).toHaveBeenCalledTimes(1);
  });

  it('should not grant approval when a fresh role check fails', async () => {
    roleService.roles = approver.roles;
    userService.getUserDetails.and.returnValue(throwError(() => new HttpErrorResponse({ status: 503 })));

    const result = await firstValueFrom(guard.canActivate());

    expect(router.serializeUrl(result as UrlTree)).toBe('/service-down');
    expect(authService.loginRedirect).not.toHaveBeenCalled();
  });
});
