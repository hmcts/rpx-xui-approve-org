import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { FeatureToggleService, User } from '@hmcts/rpx-xui-common-lib';
import { Store, select } from '@ngrx/store';
import { asapScheduler, defer, EMPTY, Observable, of, Subscription, throwError } from 'rxjs';
import { catchError, filter, map, observeOn, retry, switchMap, take, tap } from 'rxjs/operators';
import { AppConstants } from '../../../app/app.constants';
import { GetUserDetails, getAppState } from '../../../app/store';
import { AppUtils } from '../../../app/utils/app-utils';
import { UsersService } from '../../../org-manager/services';
import { LovRefDataModel } from '../../../shared/models/lovRefData.model';
import { LovRefDataService } from '../../../shared/services/lov-ref-data.service';
import { handleFatalErrors, WILDCARD_SERVICE_DOWN } from '../../../shared/utils/handle-fatal-errors';
import { UserApprovalGuard } from '../../guards/users-approval.guard';
import { OrganisationUserListModel, OrganisationVM } from '../../models/organisation';
import { OrganisationService } from '../../services/organisation.service';
import { PbaAccountDetails } from '../../services/pba-account-details.services';
import * as fromStore from '../../store';

/**
 * Bootstraps Organisation Details
 */
@Component({
  selector: 'app-org-details',
  templateUrl: './organisation-details.component.html',
  standalone: false
})
export class OrganisationDetailsComponent implements OnInit, OnDestroy {
  public readonly CATEGORY_ORGANISATION_TYPE = 'OrgType';
  public orgs$: Observable<OrganisationVM>;
  public userLists$: Observable<OrganisationUserListModel>;
  public showUsers = false;
  public isXuiApproverUserdata = false;
  public showUserNavigation = false;
  public organisationId: string;
  public organisationAdminEmail: string;
  public isActiveOrg = false;
  public organisationDeletable = false;
  public currentPageNumber: number = 1;
  public pageTotalSize: number;
  public newRegisterOrg = false;
  public organisationTypes: LovRefDataModel[];
  private initialiseOrganisationSubscription: Subscription;
  private approvalRoleSubscription: Subscription;
  private userDetailsRetrySubscription: Subscription;
  private readonly getAllLoadedSubscription: Subscription;
  private readonly getOrganisationDeletableSubscription: Subscription;
  public orgTypeSubscription: Subscription;
  public orgId: string;

  constructor(
    private readonly router: Router,
    private readonly store: Store<fromStore.OrganisationRootState>,
    private readonly userApprovalGuard: UserApprovalGuard,
    private readonly route: ActivatedRoute,
    public readonly pbaAccountDetails: PbaAccountDetails,
    private readonly userService: UsersService,
    private readonly organisationService: OrganisationService,
    private readonly lovRefDataService: LovRefDataService,
    private readonly featureToggleService: FeatureToggleService) {
    this.route.params.subscribe((params) => {
      this.orgId = params.orgId ? params.orgId : '';
    });
  }

  public ngOnInit(): void {
    this.approvalRoleSubscription = this.userApprovalGuard.isUserApprovalRole().pipe(
      tap((isUserApproval) => {
        this.isXuiApproverUserdata = isUserApproval;
        if (isUserApproval && this.isActiveOrg && this.organisationId) {
          if (this.showUsers) {
            this.showUsersTab(true);
          }
          this.pageChange(this.currentPageNumber);
        }
      }),
      switchMap((isUserApproval) => isUserApproval ? this.store.select(fromStore.getShowOrgDetailsUserTabSelector) : of(false))
    ).subscribe((showUsers) => this.showUsers = showUsers);

    this.initialiseOrganisationSubscription = this.featureToggleService.getValue(AppConstants.FEATURE_NAMES.newRegisterOrg, false).pipe(
      switchMap((newRegisterOrgFeature) => {
        this.newRegisterOrg = newRegisterOrgFeature;
        if (this.newRegisterOrg) {
          this.orgTypeSubscription = this.lovRefDataService.getListOfValues(this.CATEGORY_ORGANISATION_TYPE, true).subscribe((orgTypes) => {
            this.organisationTypes = orgTypes;
          });
        }
        const request = { id: this.orgId, version: newRegisterOrgFeature ? 'v2' : 'v1' };
        return defer(() => this.organisationService.getSingleOrganisation(request)).pipe(
          retry({ count: 1, delay: (error: HttpErrorResponse) => this.waitForRolesToRetry(error) }),
          take(1),
          map((apiOrg) => AppUtils.mapOrganisation(apiOrg)),
          catchError((error: HttpErrorResponse) => {
            handleFatalErrors(error.status, this.router, WILDCARD_SERVICE_DOWN);
            return EMPTY;
          })
        );
      })
    ).subscribe((organisationVM) => {
      this.organisationId = organisationVM.organisationId;
      this.organisationAdminEmail = organisationVM.adminEmail;
      this.isActiveOrg = organisationVM.status === 'ACTIVE';
      this.showUserNavigation = this.isActiveOrg;

      if (this.isActiveOrg) {
        this.organisationService.getOrganisationDeletableStatus(this.organisationId).subscribe((value) => this.organisationDeletable = value);
      }

      let ids: string;

      if (organisationVM.pendingPaymentAccount && organisationVM.pendingPaymentAccount.length) {
        organisationVM.pendingPaymentAccount.forEach((pbaNumber) => {
          ids = !ids ? pbaNumber : `${ids},${pbaNumber}`;
        });
        this.pbaAccountDetails.getAccountDetails(ids).pipe(take(1)).subscribe((accountResponse) => {
          organisationVM.accountDetails = accountResponse;
        });
      } else if (organisationVM.pbaNumber && organisationVM.pbaNumber.length) {
        organisationVM.pbaNumber.forEach((pbaNumber) => {
          ids = !ids ? pbaNumber : `${ids},${pbaNumber}`;
        });
        this.pbaAccountDetails.getAccountDetails(ids).pipe(take(1)).subscribe((accountResponse) => {
          organisationVM.accountDetails = accountResponse;
        });
      }

      if (this.isActiveOrg && this.organisationId) {
        this.userDetailsRetrySubscription ??= this.settledUserDetails().pipe(
          filter(({ userDetailsError }) => userDetailsError === 'unavailable')
        ).subscribe(() => this.store.dispatch(new GetUserDetails()));

        try {
          this.getAllUsers(this.organisationId);
          if (this.isXuiApproverUserdata) {
            this.pageChange(this.currentPageNumber);
          } else {
            this.userLists$ = this.organisationService.getOrganisationUsers(this.organisationId, this.currentPageNumber - 1).pipe(
              map((data) => ({
                users: AppUtils.mapUsers(data.users),
                isError: false
              }))
            );
          }
          // eslint-disable-next-line no-empty
        } catch {}
      }
      this.orgs$ = of(organisationVM);
    });
  }

  private settledUserDetails() {
    return this.store.select(getAppState).pipe(
      filter(({ loading, userDetails, userDetailsError }) => !loading && (!!userDetails || userDetailsError !== null)),
      take(1),
      // Dispatch after the completed request has left the effect's exhaustMap.
      observeOn(asapScheduler)
    );
  }

  private waitForRolesToRetry(error: HttpErrorResponse): Observable<unknown> {
    if (error.status !== HttpStatusCode.ServiceUnavailable) {
      return throwError(() => error);
    }

    return this.settledUserDetails().pipe(
      switchMap((state) => {
        if (state.userDetailsError !== 'unavailable') {
          return of(state);
        }
        this.store.dispatch(new GetUserDetails());
        return this.settledUserDetails();
      }),
      switchMap(({ userDetails }) => userDetails ? of(userDetails) : throwError(() => error))
    );
  }

  private getAllUsers(orgId: string) {
    return this.userService.getAllUsersList(orgId).subscribe(((userList) => {
      this.pageTotalSize = userList.users.length;
    }));
  }

  public pageChange(pageNumber: number) {
    this.currentPageNumber = pageNumber;
    this.store.dispatch(new fromStore.LoadOrganisationUsers({ orgId: this.organisationId, pageNo: this.currentPageNumber - 1 }));
    this.userLists$ = this.store.pipe(select(fromStore.getOrganisationUsersList));
  }

  public onGoBack() {
    if (this.showUsers) {
      this.showUsersTab(false);
      return;
    }

    this.router.navigateByUrl(this.isActiveOrg ? '/active-organisation' : '/pending-organisations');
  }

  public approveOrganisation(data: OrganisationVM) {
    if (data) {
      const navigationExtras = {
        state: {
          data
        }
      };
      this.router.navigateByUrl('/approve-organisations', navigationExtras);
    }
  }

  public deleteOrganisation(data: OrganisationVM) {
    if (data) {
      const navigationExtras = {
        state: {
          data
        }
      };
      this.router.navigateByUrl('/delete-organisation', navigationExtras);
    }
  }

  public reviewOrganisation(data: OrganisationVM): void {
    if (data) {
      const navigationExtras = {
        state: {
          data
        }
      };
      this.router.navigateByUrl('/review-organisation', navigationExtras);
    }
  }

  public showUsersTab(showUsers: boolean) {
    this.showUsers = showUsers;
    this.store.dispatch(new fromStore.ShowOrganisationDetailsUserTab({ orgId: this.organisationId, showUserTab: showUsers }));
  }

  public onShowUserDetails(user: User) {
    if (user) {
      this.store.dispatch(new fromStore.ShowUserDetails({ userDetails: user, isSuperUser: this.organisationAdminEmail === user.email, orgId: this.organisationId }));
    }
  }

  public ngOnDestroy() {
    this.initialiseOrganisationSubscription?.unsubscribe();
    if (this.getAllLoadedSubscription) {
      this.getAllLoadedSubscription.unsubscribe();
    }
    this.approvalRoleSubscription?.unsubscribe();
    this.userDetailsRetrySubscription?.unsubscribe();
    this.store.dispatch(new fromStore.ShowOrganisationDetailsUserTab({ orgId: this.organisationId, showUserTab: false }));

    if (this.getOrganisationDeletableSubscription) {
      this.getOrganisationDeletableSubscription.unsubscribe();
    }

    if (this.orgTypeSubscription) {
      this.orgTypeSubscription.unsubscribe();
    }

    // Update the "organisation deletable" status in the store manually to false (to avoid the "Delete" button being
    // displayed when it shouldn't)
    this.store.dispatch(new fromStore.GetOrganisationDeletableStatusSuccess(false));
  }
}
