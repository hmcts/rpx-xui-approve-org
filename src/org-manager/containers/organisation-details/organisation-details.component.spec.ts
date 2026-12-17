import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { ExuiCommonLibModule, FeatureToggleService, User } from '@hmcts/rpx-xui-common-lib';
import { combineReducers, Store, StoreModule } from '@ngrx/store';
import { CookieModule } from 'ngx-cookie';
import { RpxTranslationService } from 'rpx-xui-translation';
import { Observable, of } from 'rxjs';

import * as fromRoot from '../../../app/store';
import { UserApprovalGuard } from '../../../org-manager/guards';
import { OrganisationVM } from '../../../org-manager/models/organisation';
import { OrganisationService, PbaAccountDetails, UsersService } from '../../../org-manager/services';
import * as fromOrganisationPendingStore from '../../store';
import { OrganisationDetailsComponent } from './organisation-details.component';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';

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
  let mockedUserApprovalGuard: any;
  let mockedPBARouter: any;
  let featureToggleServiceMock: any;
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
      ExuiCommonLibModule,
      RouterTestingModule,
      CookieModule.forRoot(),
      RouterTestingModule.withRoutes([
        { path: 'active-organisation', component: MockComponent },
        { path: 'pending-organisations', component: MockComponent }
      ])],
      providers: [
        OrganisationService, PbaAccountDetails, UserApprovalGuard, UsersService,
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
    mockedUserApprovalGuard = TestBed.inject(UserApprovalGuard);
    mockedPBARouter = TestBed.inject(Router);
    featureToggleServiceMock = TestBed.inject(FeatureToggleService);
    spyOn(mockedUserApprovalGuard, 'isUserApprovalRole').and.returnValue(true);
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

  it('should expose accessible tabs and update selection with the keyboard', () => {
    component.showUserNavigation = true;
    fixture.detectChanges();

    const tabs = fixture.nativeElement.querySelectorAll('[role="tab"]');
    const organisationDetailsTab = tabs[0] as HTMLButtonElement;
    const usersTab = tabs[1] as HTMLButtonElement;

    expect(tabs.length).toBe(2);
    expect(organisationDetailsTab.tagName).toBe('BUTTON');
    expect(usersTab.tagName).toBe('BUTTON');
    expect(organisationDetailsTab.getAttribute('aria-selected')).toBe('true');
    expect(organisationDetailsTab.getAttribute('tabindex')).toBe('0');
    expect(usersTab.getAttribute('aria-selected')).toBe('false');
    expect(usersTab.getAttribute('tabindex')).toBe('-1');
    expect(fixture.nativeElement.querySelectorAll('[role="tabpanel"]').length).toBe(2);

    organisationDetailsTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    fixture.detectChanges();

    expect(component.showUsers).toBeTrue();
    expect(usersTab.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(usersTab);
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
