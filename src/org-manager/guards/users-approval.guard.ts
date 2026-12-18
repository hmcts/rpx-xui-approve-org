import { Injectable } from '@angular/core';

import { Store } from '@ngrx/store';
import { RoleService } from '@hmcts/rpx-xui-common-lib';
import { Observable } from 'rxjs';
import { map, take, tap } from 'rxjs/operators';
import { AppConstants } from 'src/app/app.constants';
import * as fromRoot from '../../app/store';
import * as fromStore from '../store';

@Injectable({
  providedIn: 'root'
})
export class UserApprovalGuard {
  constructor(
        private readonly roleService: RoleService,
        private readonly store: Store<fromStore.OrganisationRootState>
  ) {}

  public canActivate(): Observable<boolean> {
    return this.isUserApprovalRole().pipe(
      tap((isUserApproval) => {
        if (!isUserApproval) {
          this.redirectToPendingOrgs();
        }
      })
    );
  }

  public isUserApprovalRole(): Observable<boolean> {
    return this.roleService.roles$.pipe(
      take(1),
      map((roles) => roles.includes(AppConstants.XUI_APPROVAL_ROLE))
    );
  }

  public redirectToPendingOrgs() {
    this.store.dispatch(new fromRoot.Go({ path: ['/pending-organisations'] }));
  }
}

