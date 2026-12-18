import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { ExuiCommonLibModule } from '@hmcts/rpx-xui-common-lib';
import { RpxTranslationService } from 'rpx-xui-translation';
import { SessionStorageService } from '../../../shared/services/session-storage.service';
import { OrganisationAddressComponent } from '../../components/organisation-address';
import { OrganisationService } from '../../services';
import { PendingOrganisationsComponent } from './pending-organisations.component';

describe('PendingOrganisationComponent', () => {
  const url = 'api/organisations?status=PENDING,REVIEW';
  const results = {
    organisations: [{ organisationIdentifier: 'REG001', name: 'Example Firm', status: 'PENDING' }],
    total_records: 12
  };
  let component: PendingOrganisationsComponent;
  let fixture: ComponentFixture<PendingOrganisationsComponent>;
  let http: HttpTestingController;
  let storage: jasmine.SpyObj<SessionStorageService>;
  const translationMockService = jasmine.createSpyObj('translationMockService', ['translate', 'getTranslation$']);

  beforeEach((() => {
    storage = jasmine.createSpyObj<SessionStorageService>('SessionStorageService', ['getItem', 'setItem']);
    storage.getItem.and.returnValue('');
    TestBed.configureTestingModule({
      declarations: [
        PendingOrganisationsComponent,
        OrganisationAddressComponent
      ],
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
      imports: [RouterTestingModule,
        ExuiCommonLibModule],
      providers: [
        OrganisationService,
        { provide: RpxTranslationService, useValue: translationMockService },
        { provide: SessionStorageService, useValue: storage },
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting()
      ]
    }).compileComponents();

    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(PendingOrganisationsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    const request = http.expectOne(url);
    expect(request.request.body.searchRequest.sorting_parameters).toEqual([{ sort_by: 'organisationId', sort_order: 'asc' }]);
    request.flush(results);
  }));

  afterEach(() => http.verify());

  it('should create component', () => {
    expect(component).toBeTruthy();
  });

  it('should use the New registrations view', () => {
    expect(component.view).toBe('NEW');
  });

  for (const { label, field, firstOrder } of [
    { label: 'Organisation', field: 'name', firstOrder: 'asc' },
    { label: 'Date received', field: 'dateReceived', firstOrder: 'desc' },
    { label: 'Status', field: 'status', firstOrder: 'asc' }
  ]) {
    it(`toggles ${label} and exposes the selected sort on its column header`, () => {
      const table: HTMLTableElement = fixture.nativeElement.querySelector('.pending-organisations');
      const button = Array.from(table.querySelectorAll<HTMLButtonElement>('thead button')).find((control) => control.textContent.includes(label));
      expect(button).toBeDefined();
      expect(table.querySelector('th[aria-sort]')).toBeNull();
      const arrow = button.querySelector('.registration-sort-arrow[aria-hidden="true"]');
      expect(getComputedStyle(arrow, '::before').content).toBe('"▲"');
      expect(getComputedStyle(arrow, '::after').content).toBe('"▼"');
      expect(getComputedStyle(arrow).color).toBe('rgb(35, 31, 32)');
      const secondOrder = firstOrder === 'asc' ? 'desc' : 'asc';

      for (const order of [firstOrder, secondOrder]) {
        button.click();
        fixture.detectChanges();
        expect(button.isConnected).toBeTrue();
        const request = http.expectOne(url);
        expect(request.request.body.searchRequest.sorting_parameters).toEqual([{ sort_by: field, sort_order: order }]);
        request.flush(results);

        const header = table.querySelector('th[aria-sort]');
        expect(header?.contains(button)).toBeTrue();
        expect(header?.getAttribute('aria-sort')).toBe(order === 'asc' ? 'ascending' : 'descending');
        expect(getComputedStyle(arrow, '::before').content).toBe(order === 'asc' ? '"▲"' : '"▼"');
        expect(getComputedStyle(arrow, '::after').content).toBe('none');
      }
    });
  }

  it('sorts from page one with the submitted search and keeps the sort on later pages', () => {
    TestBed.inject(OrganisationService).setOrganisationSearchString('Firm');
    http.expectOne(url).flush(results);
    component.onPaginationHandler(2);
    http.expectOne(url).flush({ ...results, organisations: [{ ...results.organisations[0], name: 'Page two Firm' }] });
    storage.getItem.and.returnValue('Unsubmitted draft');

    const table: HTMLTableElement = fixture.nativeElement.querySelector('.pending-organisations');
    const button = table.tHead.rows[0].cells[3].querySelector('button');
    expect(table.tBodies[0].textContent).toContain('Page two Firm');
    expect(fixture.nativeElement.querySelector('.hmcts-pagination__item--active')?.textContent.trim()).toBe('2');
    button.focus();
    button.click();
    fixture.detectChanges();
    expect(document.activeElement).toBe(button);
    expect(table.tBodies[0].rows.length).toBe(0);
    expect(table.tBodies[0].getAttribute('aria-busy')).toBe('true');
    expect(fixture.nativeElement.querySelector('xuilib-hmcts-pagination')).toBeNull();

    const sortRequest = http.expectOne(url);
    expect(sortRequest.request.body.searchRequest).toEqual({
      search_filter: 'Firm',
      pagination_parameters: { page_number: 1, page_size: 10 },
      sorting_parameters: [{ sort_by: 'dateReceived', sort_order: 'desc' }]
    });
    sortRequest.flush(results);
    expect(document.activeElement).toBe(button);
    expect(table.tBodies[0].textContent).toContain('Example Firm');
    expect(table.tBodies[0].getAttribute('aria-busy')).toBeNull();
    expect(fixture.nativeElement.querySelector('.hmcts-pagination__item--active')?.textContent.trim()).toBe('1');

    component.onPaginationHandler(2);
    const pageRequest = http.expectOne(url);
    expect(pageRequest.request.body.searchRequest).toEqual({
      search_filter: 'Firm',
      pagination_parameters: { page_number: 2, page_size: 10 },
      sorting_parameters: [{ sort_by: 'dateReceived', sort_order: 'desc' }]
    });
    pageRequest.flush(results);
  });

  it('cancels an earlier request when another sort is selected', () => {
    component.sortBy('name');
    const olderRequest = http.expectOne(url);
    component.sortBy('status');
    expect(olderRequest.cancelled).toBeTrue();
    http.expectOne(url).flush(results);
  });

  it('restores the default order and cancels the sorted request on Reset', () => {
    const service = TestBed.inject(OrganisationService);
    component.sortBy('dateReceived');
    http.expectOne(url).flush(results);
    service.resetPaginationParameters();
    service.setOrganisationSearchString('Firm');
    const search = http.expectOne(url);
    expect(search.request.body.searchRequest.sorting_parameters).toEqual([{ sort_by: 'dateReceived', sort_order: 'desc' }]);
    search.flush(results);

    component.onPaginationHandler(2);
    const sortedPage = http.expectOne(url);
    service.resetPaginationParameters(true);
    service.setOrganisationSearchString('');

    expect(sortedPage.cancelled).toBeTrue();
    const reset = http.expectOne(url);
    expect(reset.request.body.searchRequest).toEqual({
      search_filter: '',
      sorting_parameters: [{ sort_by: 'organisationId', sort_order: 'asc' }],
      pagination_parameters: { page_number: 1, page_size: 10 }
    });
    reset.flush(results);
    expect(storage.setItem.calls.mostRecent().args).toEqual(['searchString', '']);
    expect(fixture.nativeElement.querySelector('th[aria-sort]')).toBeNull();
  });
});
