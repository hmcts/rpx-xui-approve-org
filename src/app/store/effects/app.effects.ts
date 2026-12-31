import { Injectable } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { RoleService } from '@hmcts/rpx-xui-common-lib';
import { Actions, createEffect, ofType } from '@ngrx/effects';
import { of } from 'rxjs';
import { catchError, exhaustMap, map, switchMap, takeUntil, tap } from 'rxjs/operators';
import { SessionStorageService } from '../../../shared/services/session-storage.service';
import { LogOutKeepAliveService } from '../../services/keep-alive/keep-alive.service';
import { UserService } from '../../services/user-service/user.service';
import * as routerAction from '../../store/actions/router.action';
import * as appActions from '../actions';

@Injectable()
export class AppEffects {
  constructor(
        private readonly actions$: Actions,
        private readonly logOutService: LogOutKeepAliveService,
        private readonly userService: UserService,
        private readonly sessionStorageService: SessionStorageService,
        private readonly roleService: RoleService
  ) {}

  public logout$ = createEffect(() => this.actions$.pipe(
    ofType(appActions.LOGOUT),
    map(() => {
      this.roleService.roles = [];
      window.location.href = '/auth/logout';
    })
  ), { dispatch: false });

  public sigout$ = createEffect(() => this.actions$.pipe(
    ofType(appActions.SIGNED_OUT),
    switchMap(() => {
      return this.logOutService.logOut().pipe(
        map(() => new appActions.SignedOutSuccess())
      );
    })
  ));

  public signedOutSuccess$ = createEffect(() => this.actions$.pipe(
    ofType(appActions.SIGNED_OUT_SUCCESS),
    map(() => {
      this.roleService.roles = [];
      return new appActions.Go({ path: ['/signed-out'] });
    })
  ));

  // User details already goes through the server's keepalive and token refresh middleware.
  public getUser$ = createEffect(() => this.actions$.pipe(
    ofType(appActions.GET_USER_DETAILS, appActions.KEEP_ALIVE),
    exhaustMap(() => this.userService.getUserDetails().pipe(
      map((userDetails) => {
        const roles = Array.isArray(userDetails.roles) ? userDetails.roles.filter((role) => typeof role === 'string') : [];
        this.roleService.roles = roles;
        return new appActions.GetUserDetailsSuccess({ ...userDetails, roles });
      }),
      catchError((error: HttpErrorResponse) => {
        this.roleService.roles = [];
        return of(new appActions.GetUserDetailsFailure(error));
      }),
      takeUntil(this.actions$.pipe(ofType(appActions.LOGOUT, appActions.SIGNED_OUT_SUCCESS)))
    ))
  ));

  public storeUserDetailsForLogging$ = createEffect(() => this.actions$.pipe(
    ofType<appActions.GetUserDetailsSuccess>(appActions.GET_USER_DETAILS_SUCCESS),
    tap(({ payload }) => {
      try {
        this.sessionStorageService.setItem('userDetails', JSON.stringify(payload));
      } catch {
        // Logging context is optional when browser storage is unavailable.
      }
    })
  ), { dispatch: false });

  public addGlobalErrorEffect$ = createEffect(() => this.actions$.pipe(
    ofType(appActions.APP_ADD_GLOBAL_ERROR),
    map(() => {
      return new routerAction.Go({ path: ['/service-down'] });
    })
  ));
}
