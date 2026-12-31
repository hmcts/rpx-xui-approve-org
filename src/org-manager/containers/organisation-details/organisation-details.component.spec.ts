import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { ComponentFixture, fakeAsync, flushMicrotasks, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { ExuiCommonLibModule, FeatureToggleService, RoleService, User } from '@hmcts/rpx-xui-common-lib';
import { EffectsModule } from '@ngrx/effects';
import { combineReducers, Store, StoreModule } from '@ngrx/store';
import { CookieModule } from 'ngx-cookie';
import { RpxTranslationService } from 'rpx-xui-translation';
import { Observable, of, Subject } from 'rxjs';

import { AppConstants } from '../../../app/app.constants';
import { LogOutKeepAliveService } from '../../../app/services/keep-alive/keep-alive.service';
import * as fromRoot from '../../../app/store';
import { OrganisationVM } from '../../../org-manager/models/organisation';
import { OrganisationService, PbaAccountDetails, UsersService } from '../../../org-manager/services';
import { AuthService } from '../../../services/auth/auth.service';
import { SessionStorageService } from '../../../shared/services/session-storage.service';
import * as fromOrganisationPendingStore from '../../store';
import { OrganisationDetailsComponent } from './organisation-details.component';
import { HttpErrorResponse, provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';

@Component({
  selector: 'app-mock',
  template: '',
  standalone: false
})
class MockComponent { }

describe('OrganisationDetailsComponent', () => {
  const MOCKED_ORGANISATION = {
    name: 'KapilgI2qEnW67CPGZrHvbTxt JainqyXJo07tRocHYtq2Ci0o',
    organisationIdentifier: 'NW1U3XB',
    contactInformation: [
      {
        addressId: '6db39256-2a23-47ae-b189-e6cddb1e0773',
        uprn: null,
        created: '2020-02-25T22:02:50.166',
        addressLine1: '898 high road',
        addressLine2: 'qQvwFQMQyJeIBsBDSpmH qu7mIFeGBizMp45opSfj',
        addressLine3: 'Maharaj road',
        townCity: 'West Kirby',
        county: 'Wirral',
        country: 'UK',
        postCode: 'TEST1',
        dxAddress: [
          {
            dxNumber: 'DX 1121111990',
            dxExchange: '112111192099908492'
          }
        ]
      }
    ],
    status: 'ACTIVE',
    sraId: 'TRAl97YUHcGqstqpQ3',
    sraRegulated: true,
    companyNumber: 'EzdZEd3P',
    companyUrl: 'www.trxdj6vkMXGN2C4XT.com',
    superUser: {
      firstName: 'qQvwFQMQyJeIBsBDSpmH',
      lastName: 'qu7mIFeGBizMp45opSfj',
      email: 'tpawzmujvlikoqitql@email.co.uk'
    },
    paymentAccount: [
      'PBA4U2PVOH',
      'PBAA1X2TGM'
    ]
  };

  const MOCKED_ACCOUNTS = [{ account_name: 'not found' }, { account_name: 'not found' }];

  const MOCKED_USERS = {
    organisationIdentifier: 'NW1U3XB',
    users: [
      {
        userIdentifier: '7af325d1-49d3-4b27-9113-1583915364fb',
        firstName: 'qQvwFQMQyJeIBsBDSpmH',
        lastName: 'qu7mIFeGBizMp45opSfj',
        email: 'tpawzmujvlikoqitql@email.co.uk',
        idamStatus: 'ACTIVE',
        roles: null,
        idamStatusCode: '404',
        idamMessage: 'The user could not be found: 7af325d1-49d3-4b27-9113-1583915364fb'
      }
    ]
  };
  let component: OrganisationDetailsComponent;
  let fixture: ComponentFixture<OrganisationDetailsComponent>;
  let store: Store<fromOrganisationPendingStore.OrganisationRootState>;
  let mockedOrganisationService: any;
  let mockedPbaAccountDetails: any;
  let mockedPBARouter: any;
  let featureToggleServiceMock: any;
  let roleService: RoleService;
  const organisationVM: OrganisationVM = {
    organisationId: '123',
    status: 'valid',
    admin: 'Glen Byrne',
    firstName: 'Glen',
    lastName: 'Byrne',
    adminEmail: 'test@mail.com',
    addressLine1: 'AddressLine1',
    addressLine2: 'AddressLine2',
    townCity: 'Sutton',
    county: 'Surrey',
    name: 'Glen Byrne',
    view: 'View',
    pbaNumber: ['PBA1234567'],
    dxNumber: [123456]
  };
  const translationMockService = jasmine.createSpyObj('translationMockService', ['translate', 'getTranslation$']);

  beforeEach((() => {
    TestBed.configureTestingModule({
      declarations: [
        OrganisationDetailsComponent, MockComponent
      ],
      schemas: [
        CUSTOM_ELEMENTS_SCHEMA
      ],
      imports: [StoreModule.forRoot({
        ...fromRoot.reducers,
        orgState: combineReducers(fromOrganisationPendingStore.reducers)
      }),
      EffectsModule.forRoot([fromRoot.AppEffects]),
      ExuiCommonLibModule,
      RouterTestingModule,
      CookieModule.forRoot(),
      RouterTestingModule.withRoutes([
        { path: 'active-organisation', component: MockComponent },
        { path: 'pending-organisations', component: MockComponent }
      ])],
      providers: [
        OrganisationService, PbaAccountDetails, UsersService,
        { provide: LogOutKeepAliveService, useValue: {} },
        { provide: SessionStorageService, useValue: { setItem: () => {} } },
        { provide: AuthService, useValue: jasmine.createSpyObj('AuthService', ['loginRedirect']) },
        { provide: RpxTranslationService, useValue: translationMockService },
        {
          provide: ActivatedRoute,
          useValue: {
            params: of({
              orgId: 'orgTestId'
            })
          }
        },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting()
      ]
    }).compileComponents();
    store = TestBed.inject(Store);
    mockedOrganisationService = TestBed.inject(OrganisationService);
    mockedPbaAccountDetails = TestBed.inject(PbaAccountDetails);
    mockedPBARouter = TestBed.inject(Router);
    featureToggleServiceMock = TestBed.inject(FeatureToggleService);
    roleService = TestBed.inject(RoleService);
    roleService.roles = [AppConstants.XUI_APPROVAL_ROLE];
    spyOn(mockedOrganisationService, 'getSingleOrganisation').and.returnValue(of(MOCKED_ORGANISATION));
    spyOn(mockedOrganisationService, 'getOrganisationUsers').and.returnValue(of(MOCKED_USERS));
    spyOn(mockedOrganisationService, 'getOrganisationDeletableStatus').and.returnValue(of('true'));
    spyOn(mockedPbaAccountDetails, 'getAccountDetails').and.returnValue(of(MOCKED_ACCOUNTS));
    spyOn(mockedPBARouter, 'navigateByUrl').and.returnValue(of(MOCKED_ACCOUNTS));
    spyOn(store, 'dispatch').and.callThrough();
    spyOn(featureToggleServiceMock, 'getValue').and.returnValue(of(true));
    fixture = TestBed.createComponent(OrganisationDetailsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }));

  it('should have a component', () => {
    expect(component).toBeTruthy();
  });

  it('restores approval users and the selected tab after roles recover without reloading the organisation', () => {
    fixture.destroy();
    roleService.roles = [];
    const dispatch = store.dispatch as jasmine.Spy;
    dispatch.calls.reset();
    mockedOrganisationService.getSingleOrganisation.calls.reset();
    fixture = TestBed.createComponent(OrganisationDetailsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    const orgId = MOCKED_ORGANISATION.organisationIdentifier;
    const loadUsers = new fromOrganisationPendingStore.LoadOrganisationUsers({ orgId, pageNo: 0 });
    store.dispatch(new fromOrganisationPendingStore.ShowOrganisationDetailsUserTab({ orgId, showUserTab: true }));
    expect(component.isXuiApproverUserdata).toBeFalse();
    expect(component.showUsers).toBeFalse();
    expect(dispatch).not.toHaveBeenCalledWith(loadUsers);

    roleService.roles = [AppConstants.XUI_APPROVAL_ROLE];
    expect(component.isXuiApproverUserdata).toBeTrue();
    expect(component.showUsers).toBeTrue();
    expect(dispatch).toHaveBeenCalledWith(loadUsers);

    roleService.roles = ['prd-admin', AppConstants.XUI_APPROVAL_ROLE];
    expect(dispatch.calls.allArgs().filter(([action]) => action.type === loadUsers.type).length).toBe(1);
    expect(mockedOrganisationService.getSingleOrganisation).toHaveBeenCalledTimes(1);

    roleService.roles = ['prd-admin'];
    expect(component.isXuiApproverUserdata).toBeFalse();
    expect(component.showUsers).toBeFalse();

    store.dispatch(new fromOrganisationPendingStore.ShowOrganisationDetailsUserTab({ orgId: 'another-org', showUserTab: false }));
    component.showUsersTab(true);
    roleService.roles = [AppConstants.XUI_APPROVAL_ROLE];
    expect(component.showUsers).toBeTrue();

    fixture.destroy();
    dispatch.calls.reset();
    roleService.roles = [AppConstants.XUI_APPROVAL_ROLE];
    expect(dispatch).not.toHaveBeenCalledWith(loadUsers);
  });

  for (const userDetailsFailsFirst of [true, false]) {
    it(`retries User Details once when the 503 arrives ${userDetailsFailsFirst ? 'before' : 'after'} the organisation loads`, fakeAsync(() => {
      fixture.destroy();
      roleService.roles = [];
      const http = TestBed.inject(HttpTestingController);
      const organisation = new Subject<typeof MOCKED_ORGANISATION>();
      mockedOrganisationService.getSingleOrganisation.calls.reset();
      mockedOrganisationService.getSingleOrganisation.and.returnValue(organisation);
      store.dispatch(new fromRoot.GetUserDetails());
      const initialUserDetails = http.expectOne('/api/user/details');
      const failUserDetails = () => initialUserDetails.flush(null, { status: 503, statusText: 'Service Unavailable' });

      if (userDetailsFailsFirst) {
        failUserDetails();
      }
      fixture = TestBed.createComponent(OrganisationDetailsComponent);
      component = fixture.componentInstance;
      fixture.detectChanges();
      organisation.next(MOCKED_ORGANISATION);
      if (!userDetailsFailsFirst) {
        http.expectNone('/api/user/details');
        failUserDetails();
      }
      flushMicrotasks();

      expect(component.isXuiApproverUserdata).toBeFalse();
      http.expectOne('/api/user/details').flush({ roles: ['prd-admin', AppConstants.XUI_APPROVAL_ROLE] });

      expect(component.isXuiApproverUserdata).toBeTrue();
      expect(store.dispatch).toHaveBeenCalledWith(new fromOrganisationPendingStore.LoadOrganisationUsers({
        orgId: MOCKED_ORGANISATION.organisationIdentifier,
        pageNo: 0
      }));
      expect(mockedOrganisationService.getSingleOrganisation).toHaveBeenCalledTimes(1);
      http.expectNone('/api/user/details');
    }));
  }

  for (const userDetailsAlsoFails of [false, true]) {
    it(`retries the organisation after roles recover when User Details ${userDetailsAlsoFails ? 'also gets a 503' : 'is pending'}`, fakeAsync(() => {
      fixture.destroy();
      roleService.roles = [];
      const http = TestBed.inject(HttpTestingController);
      const organisation = new Subject<typeof MOCKED_ORGANISATION>();
      mockedOrganisationService.getSingleOrganisation.calls.reset();
      mockedOrganisationService.getSingleOrganisation.and.returnValues(organisation, of(MOCKED_ORGANISATION));
      store.dispatch(new fromRoot.GetUserDetails());
      let userDetails = http.expectOne('/api/user/details');
      fixture = TestBed.createComponent(OrganisationDetailsComponent);
      component = fixture.componentInstance;
      fixture.detectChanges();

      organisation.error(new HttpErrorResponse({ status: 503 }));
      expect(mockedOrganisationService.getSingleOrganisation).toHaveBeenCalledTimes(1);
      if (userDetailsAlsoFails) {
        userDetails.flush(null, { status: 503, statusText: 'Service Unavailable' });
        flushMicrotasks();
        userDetails = http.expectOne('/api/user/details');
        expect(mockedOrganisationService.getSingleOrganisation).toHaveBeenCalledTimes(1);
      }
      userDetails.flush({ roles: ['prd-admin', AppConstants.XUI_APPROVAL_ROLE] });
      flushMicrotasks();

      expect(mockedOrganisationService.getSingleOrganisation).toHaveBeenCalledTimes(2);
      expect(mockedOrganisationService.getSingleOrganisation).toHaveBeenCalledWith({ id: 'orgTestId', version: 'v2' });
      expect(component.organisationId).toBe(MOCKED_ORGANISATION.organisationIdentifier);
      expect(component.isXuiApproverUserdata).toBeTrue();
      http.expectNone('/api/user/details');
    }));
  }

  it('returns from Users to the same organisation details', () => {
    component.showUsersTab(true);
    expect(component.showUsers).toBeTrue();

    component.onGoBack();

    expect(component.showUsers).toBeFalse();
    expect(store.dispatch).toHaveBeenCalledWith(new fromOrganisationPendingStore.ShowOrganisationDetailsUserTab({
      orgId: MOCKED_ORGANISATION.organisationIdentifier,
      showUserTab: false
    }));
    expect(mockedPBARouter.navigateByUrl).not.toHaveBeenCalled();
  });

  it('returns from organisation details to the active list for an active organisation', () => {
    component.isActiveOrg = true;
    component.onGoBack();
    expect(mockedPBARouter.navigateByUrl).toHaveBeenCalledOnceWith('/active-organisation');
  });

  it('returns from organisation details to the pending list for a pending organisation', () => {
    component.isActiveOrg = false;
    component.onGoBack();
    expect(mockedPBARouter.navigateByUrl).toHaveBeenCalledOnceWith('/pending-organisations');
  });

  it('should set showUsersTab to true or false', () => {
    component.showUsersTab(false);
    expect(component.showUsers).toBeFalsy();

    component.showUsersTab(true);
    expect(component.showUsers).toBeTruthy();
  });

  it('should return approve organisation link', () => {
    component.approveOrganisation(organisationVM);
    expect(mockedPBARouter.navigateByUrl).toHaveBeenCalled();
  });

  it('should return delete organisation link', () => {
    component.deleteOrganisation(organisationVM);
    expect(mockedPBARouter.navigateByUrl).toHaveBeenCalled();
  });

  it('should return review organisation link', () => {
    component.reviewOrganisation(organisationVM);
    expect(mockedPBARouter.navigateByUrl).toHaveBeenCalled();
  });

  it('should show user details', () => {
    const user: User = {
      ['key']: 'test1',
      routerLink: '/test/test1',
      routerLinkTitle: 'Tets',
      fullName: 'Rowdy Rathore',
      email: 'test@mail.com',
      status: 'valid',
      resendInvite: false
    };
    component.onShowUserDetails(user);
    expect(store.dispatch).toHaveBeenCalled();
  });

  it('should return pageNumber', () => {
    component.pageChange(2);
    expect(component.currentPageNumber).toEqual(2);
    expect(store.dispatch).toHaveBeenCalled();
  });

  describe('ngOnDestroy', () => {
    it('should unsubscribe from observables when subscribed', () => {
      component.orgTypeSubscription = new Observable().subscribe();
      const componentOrgTypeSubscriptionUnsubscribeSpy = spyOn(component.orgTypeSubscription, 'unsubscribe');
      component.ngOnDestroy();
      expect(componentOrgTypeSubscriptionUnsubscribeSpy).toHaveBeenCalled();
    });

    it('should not unsubscribe from observables when not subscribed', () => {
      component.orgTypeSubscription = new Observable().subscribe();
      const componentOrgTypeSubscriptionUnsubscribeSpy = spyOn(component.orgTypeSubscription, 'unsubscribe');
      component.orgTypeSubscription = undefined;
      component.ngOnDestroy();
      expect(componentOrgTypeSubscriptionUnsubscribeSpy).not.toHaveBeenCalled();
    });
  });
});
