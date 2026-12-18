import { Injectable } from '@angular/core';
import { ActivatedRouteSnapshot, CanActivate, RedirectCommand, Router, RouterStateSnapshot, UrlTree } from '@angular/router';
import { RoleGuard } from '@hmcts/rpx-xui-common-lib';
import { Store } from '@ngrx/store';
import { Observable, of } from 'rxjs';
import { filter, switchMap, take } from 'rxjs/operators';
import { getAppState, State } from '../../app/store';

@Injectable({ providedIn: 'root' })
export class SessionRoleGuard implements CanActivate {
  constructor(
    private readonly store: Store<State>,
    private readonly router: Router,
    private readonly roleGuard: RoleGuard
  ) {}

  public canActivate(route: ActivatedRouteSnapshot, state: RouterStateSnapshot): Observable<boolean | UrlTree | RedirectCommand> {
    return this.store.select(getAppState).pipe(
      filter(({ loading, userDetails, userDetailsError }) => !loading && (!!userDetails || userDetailsError !== null)),
      take(1),
      switchMap(({ userDetailsError }) => {
        if (userDetailsError === 'unavailable') {
          return of(new RedirectCommand(this.router.parseUrl('/home'), { state: { returnUrl: state.url } }));
        }
        return this.roleGuard.canActivate(route);
      })
    );
  }
}
