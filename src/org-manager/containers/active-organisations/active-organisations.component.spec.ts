import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { ExuiCommonLibModule } from '@hmcts/rpx-xui-common-lib';
import { Store, StoreModule } from '@ngrx/store';
import { RpxTranslationService } from 'rpx-xui-translation';
import * as fromRoot from '../../../app/store/reducers';
import * as fromStore from '../../../org-manager/store';
import { OrganisationAddressComponent } from '../../components/organisation-address';
import { OrganisationService } from '../../services';
import { ActiveOrganisationsComponent } from './active-organisations.component';
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';

describe('Active Organisation', () => {
  let component: ActiveOrganisationsComponent;
  let fixture: ComponentFixture<ActiveOrganisationsComponent>;
  let store: Store<fromStore.OrganisationRootState>;

  beforeEach((() => {
    TestBed.configureTestingModule({
      declarations: [
        ActiveOrganisationsComponent,
        OrganisationAddressComponent
      ],
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
      imports: [RouterTestingModule,
        StoreModule.forRoot({
          ...fromRoot.reducers
        }),
        ExuiCommonLibModule],
      providers: [
        [OrganisationService],
        { provide: RpxTranslationService, useValue: jasmine.createSpyObj('translationService', ['getTranslation$']) },
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting()
      ]
    }).compileComponents();
    store = TestBed.inject(Store);

    fixture = TestBed.createComponent(ActiveOrganisationsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }));

  it('should create component', () => {
    expect(component).toBeTruthy();
  });

  it('sorts by the displayed approval date and keeps the sort across pages', () => {
    const http = TestBed.inject(HttpTestingController);
    const url = 'api/organisations?status=ACTIVE';
    const results = {
      organisations: [{
        organisationIdentifier: 'ORG123',
        name: 'Example firm',
        status: 'ACTIVE',
        dateApproved: '2025-02-16T12:00:00Z',
        dateReceived: '2025-01-07T12:00:00Z'
      }],
      total_records: 12
    };
    const initialRequest = http.expectOne(url);
    expect(initialRequest.request.body.searchRequest.sorting_parameters).toEqual([{ sort_by: 'organisationId', sort_order: 'asc' }]);
    initialRequest.flush(results);
    component.onPaginationHandler(2);
    http.expectOne(url).flush({ ...results, organisations: [{ ...results.organisations[0], name: 'Page two firm' }] });

    const table: HTMLTableElement = fixture.nativeElement.querySelector('.active-organisations');
    const cells = table.tBodies[0].rows[0].cells;
    expect(cells[3].textContent.trim()).toBe('16/02/2025');

    const approvedHeader = table.tHead.rows[0].cells[3];
    expect(approvedHeader.textContent).toContain('Date approved');
    expect(table.tBodies[0].textContent).toContain('Page two firm');
    expect(fixture.nativeElement.querySelector('.hmcts-pagination__item--active')?.textContent.trim()).toBe('2');
    const button = approvedHeader.querySelector('button');
    button.focus();
    button.click();
    fixture.detectChanges();
    expect(document.activeElement).toBe(button);
    expect(table.tBodies[0].rows.length).toBe(0);
    expect(table.tBodies[0].getAttribute('aria-busy')).toBe('true');
    expect(fixture.nativeElement.querySelector('xuilib-hmcts-pagination')).toBeNull();

    const sortedRequest = http.expectOne(url);
    expect(sortedRequest.request.body.searchRequest.sorting_parameters).toEqual([{ sort_by: 'dateApproved', sort_order: 'desc' }]);
    expect(sortedRequest.request.body.searchRequest.pagination_parameters.page_number).toBe(1);
    sortedRequest.flush(results);
    expect(document.activeElement).toBe(button);
    expect(table.tBodies[0].textContent).toContain('Example firm');
    expect(table.tBodies[0].getAttribute('aria-busy')).toBeNull();
    expect(fixture.nativeElement.querySelector('.hmcts-pagination__item--active')?.textContent.trim()).toBe('1');
    expect(approvedHeader.getAttribute('aria-sort')).toBe('descending');
    expect(getComputedStyle(button.querySelector('.registration-sort-arrow'), '::before').content).toBe('"▼"');

    component.onPaginationHandler(2);
    const nextPage = http.expectOne(url);
    expect(nextPage.request.body.searchRequest.sorting_parameters).toEqual([{ sort_by: 'dateApproved', sort_order: 'desc' }]);
    expect(nextPage.request.body.searchRequest.pagination_parameters.page_number).toBe(2);
    nextPage.flush(results);
    http.verify();
  });
});
