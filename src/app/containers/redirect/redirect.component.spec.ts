import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { Store, StoreModule } from '@ngrx/store';
import { AuthService } from '../../../services/auth/auth.service';
import { GetUserDetails, GetUserDetailsFailure, GetUserDetailsSuccess, reducers, State } from '../../store';
import { RedirectComponent } from './redirect.component';

describe('RedirectComponent', () => {
  let router: jasmine.SpyObj<Router>;
  let authService: jasmine.SpyObj<AuthService>;
  let store: Store<State>;
  let fixture: ComponentFixture<RedirectComponent>;
  const user = { email: 'test@example.com', userId: 'id', orgId: 'org' };

  beforeEach(() => {
    router = jasmine.createSpyObj('Router', ['navigate']);
    authService = jasmine.createSpyObj('AuthService', ['loginRedirect']);
    TestBed.configureTestingModule({
      imports: [CommonModule, StoreModule.forRoot(reducers)],
      declarations: [RedirectComponent],
      providers: [
        { provide: Router, useValue: router },
        { provide: AuthService, useValue: authService }
      ]
    });
    store = TestBed.inject(Store);
    fixture = TestBed.createComponent(RedirectComponent);
    fixture.detectChanges();
  });

  it('should wait for session roles and prefer organisation for users with both roles', () => {
    expect(router.navigate).not.toHaveBeenCalled();

    store.dispatch(new GetUserDetailsSuccess({ ...user, roles: ['prd-admin', 'cwd-admin'] }));

    expect(router.navigate).toHaveBeenCalledOnceWith(['organisation']);
  });

  it('should redirect a staff administrator to caseworker details', () => {
    store.dispatch(new GetUserDetailsSuccess({ ...user, roles: ['cwd-admin'] }));

    expect(router.navigate).toHaveBeenCalledOnceWith(['caseworker-details']);
  });

  it('should redirect to the not-authorised page for accounts without either role', () => {
    store.dispatch(new GetUserDetailsSuccess({ ...user, roles: ['other-role'] }));

    expect(router.navigate).toHaveBeenCalledOnceWith(['/not-authorised']);
  });

  it('should wait for a fresh response if a role request is already running on entry', () => {
    fixture.destroy();
    store.dispatch(new GetUserDetailsSuccess({ ...user, roles: ['cwd-admin'] }));
    store.dispatch(new GetUserDetails());
    fixture = TestBed.createComponent(RedirectComponent);
    fixture.detectChanges();

    expect(router.navigate).not.toHaveBeenCalled();

    store.dispatch(new GetUserDetailsSuccess({ ...user, roles: ['prd-admin'] }));
    expect(router.navigate).toHaveBeenCalledOnceWith(['organisation']);
  });

  it('should cancel the pending redirect when the component is destroyed', () => {
    fixture.destroy();
    store.dispatch(new GetUserDetailsSuccess({ ...user, roles: ['prd-admin'] }));

    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('should let the user retry a failed load and redirect on success', () => {
    store.dispatch(new GetUserDetailsFailure(new HttpErrorResponse({ status: 503 })));
    fixture.detectChanges();

    expect(router.navigate).not.toHaveBeenCalled();
    spyOn(store, 'dispatch').and.callThrough();
    const button: HTMLButtonElement = fixture.nativeElement.querySelector('button');
    expect(button.textContent).toContain('Try again');
    button.click();
    expect(store.dispatch).toHaveBeenCalledOnceWith(new GetUserDetails());

    store.dispatch(new GetUserDetailsSuccess({ ...user, roles: ['prd-admin'] }));
    expect(router.navigate).toHaveBeenCalledOnceWith(['organisation']);
  });

  it('should let users sign in again when the session has expired', () => {
    store.dispatch(new GetUserDetailsFailure(new HttpErrorResponse({ status: 401 })));
    fixture.detectChanges();

    const button: HTMLButtonElement = fixture.nativeElement.querySelector('button');
    expect(button.textContent).toContain('Sign in again');
    button.click();
    expect(authService.loginRedirect).toHaveBeenCalledTimes(1);
  });
});
