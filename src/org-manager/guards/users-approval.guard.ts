import { Injectable } from '@angular/core';
import { Router, UrlTree } from '@angular/router';
import { RoleService } from '@hmcts/rpx-xui-common-lib';
import { Store } from '@ngrx/store';
import { defer, Observable } from 'rxjs';
import { distinctUntilChanged, filter, map, take } from 'rxjs/operators';
import { AppConstants } from 'src/app/app.constants';
import { GetUserDetails, getAppState, State } from '../../app/store';
import { AuthService } from '../../services/auth/auth.service';

@Injectable({
  providedIn: 'root'
})
export class UserApprovalGuard {
  constructor(
    private readonly roleService: RoleService,
    private readonly store: Store<State>,
    private readonly authService: AuthService,
    private readonly router: Router
  ) {}

  public canActivate(): Observable<boolean | UrlTree> {
    return defer(() => {
      this.store.dispatch(new GetUserDetails());

      return this.store.select(getAppState).pipe(
        filter(({ loading, userDetails, userDetailsError }) => !loading && (!!userDetails || userDetailsError !== null)),
        take(1),
        map(({ userDetails, userDetailsError }) => {
          if (userDetailsError === 'unauthenticated') {
            this.authService.loginRedirect();
            return false;
          }
          if (userDetailsError) {
            return this.router.parseUrl('/service-down');
          }
          return userDetails?.roles.includes(AppConstants.XUI_APPROVAL_ROLE) || this.router.parseUrl('/pending-organisations');
        })
      );
    });
  }

  public isUserApprovalRole(): Observable<boolean> {
    return this.roleService.roles$.pipe(
      map((roles) => roles.includes(AppConstants.XUI_APPROVAL_ROLE)),
      distinctUntilChanged()
    );
  }
}
