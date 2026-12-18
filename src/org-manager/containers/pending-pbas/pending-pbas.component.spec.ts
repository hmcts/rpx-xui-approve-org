import { provideHttpClientTesting } from '@angular/common/http/testing';
import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { ExuiCommonLibModule } from '@hmcts/rpx-xui-common-lib';
import { RpxTranslationService } from 'rpx-xui-translation';
import { of, Subject } from 'rxjs';
import { OrganisationService, PbaService } from '../../services';
import { PendingPBAsComponent } from './pending-pbas.component';
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';

describe('PendingPBAsComponent', () => {
  let component: PendingPBAsComponent;
  let fixture: ComponentFixture<PendingPBAsComponent>;
  let router: Router;
  const pbaServiceSpy = jasmine.createSpyObj('PbaService', ['setPBAStatus', 'searchPbasWithPagination']);

  beforeEach(() => {
    router = jasmine.createSpyObj('router', ['navigate']);
    TestBed.configureTestingModule({
      declarations: [
        PendingPBAsComponent
      ],
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
      imports: [RouterTestingModule,
        ExuiCommonLibModule],
      providers: [
        { provide: PbaService, useValue: pbaServiceSpy },
        { provide: RpxTranslationService, useValue: jasmine.createSpyObj('translationService', ['getTranslation$']) },
        OrganisationService,
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting()
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(PendingPBAsComponent);
    component = fixture.componentInstance;
    router = TestBed.inject(Router);
  });

  describe('loading organisations', () => {
    const organisation = {
      organisationIdentifier: 'ORG123',
      organisationName: 'Test organisation',
      pbaNumbers: [{ pbaNumber: 'PBA1231231', dateCreated: '2022-02-21T09:10:11.000Z' }],
      superUser: { firstName: 'Test', lastName: 'Admin', email: 'admin@example.com' }
    };

    [null, undefined].forEach((superUser) => {
      it(`should load every row when an organisation has ${superUser} administrator details`, () => {
        pbaServiceSpy.searchPbasWithPagination.and.returnValue(of({
          organisations: [
            organisation,
            { ...organisation, organisationIdentifier: 'ORG456', superUser },
            { ...organisation, organisationIdentifier: 'ORG789' }
          ],
          total_records: 2604
        }));

        component.ngOnInit();

        expect(component.pbasLoaded).toBeTrue();
        expect(component.pendingPBAsCount).toBe(2604);
        expect(component.orgsWithPendingPBAs.length).toBe(3);
        expect(component.orgsWithPendingPBAs[1]).toEqual(jasmine.objectContaining({
          organisationId: 'ORG456',
          name: organisation.organisationName,
          pbaNumbers: organisation.pbaNumbers,
          admin: '',
          adminEmail: ''
        }));
        expect(component.orgsWithPendingPBAs[2].admin).toBe('Test Admin');
        expect(component.orgsWithPendingPBAs[2].adminEmail).toBe('admin@example.com');

        component.onPaginationHandler(260);

        expect(component.pagination.page_number).toBe(260);
        expect(component.orgsWithPendingPBAs.length).toBe(3);
        expect(pbaServiceSpy.searchPbasWithPagination).toHaveBeenCalledWith(jasmine.objectContaining({
          searchRequest: jasmine.objectContaining({
            pagination_parameters: { page_number: 260, page_size: 10 }
          })
        }));
      });
    });

    it('should display the available name when administrator details are incomplete', () => {
      pbaServiceSpy.searchPbasWithPagination.and.returnValue(of({
        organisations: [{ ...organisation, superUser: { firstName: 'Test' } }],
        total_records: 1
      }));

      component.ngOnInit();

      expect(component.orgsWithPendingPBAs[0].admin).toBe('Test');
      expect(component.orgsWithPendingPBAs[0].adminEmail).toBe('');
    });
  });

  describe('getReceivedDate', () => {
    beforeEach(() => {
      pbaServiceSpy.searchPbasWithPagination.and.returnValue(of());
      fixture.detectChanges();
    });

    it('should choose the earliest dateCreated from a list of string dates', () => {
      const pbaNumber = 'PBA1231231';
      const dateLatest = new Date('February 28, 2022 01:23:45').toISOString();
      const dateEarliest = new Date('February 21, 2022 09:10:11').toISOString();
      const pbaNumbers = [{ pbaNumber, dateCreated: dateLatest }, { pbaNumber, dateCreated: dateEarliest }];
      const receivedDate = component.getReceivedDate(pbaNumbers);
      component.orgsWithPendingPBAs = [{
        organisationId: 'test',
        admin: 'test',
        adminEmail: 'test@test.com',
        name: 'test',
        pbaNumbers: [{ pbaNumber }],
        receivedDate: dateEarliest
      }];
      expect(receivedDate).toEqual(dateEarliest);
    });

    it('should return pagenumber', () => {
      component.onPaginationHandler(3);
      expect(component.pagination.page_number).toEqual(3);
    });
  });

  it('keeps the sort across pages and restores the default pending-PBA search on Reset', () => {
    const results = {
      organisations: [{
        organisationIdentifier: 'ORG123',
        organisationName: 'Example firm',
        superUser: { firstName: 'Example', lastName: 'Admin', email: 'admin@example.com' },
        pbaNumbers: [{ pbaNumber: 'PBA1234567', dateCreated: '2025-01-01T12:00:00Z' }]
      }],
      total_records: 12
    };
    pbaServiceSpy.searchPbasWithPagination.and.returnValue(of(results));
    fixture.detectChanges();
    const lastSearch = () => pbaServiceSpy.searchPbasWithPagination.calls.mostRecent().args[0].searchRequest;
    expect(lastSearch().sorting_parameters).toEqual([{ sort_by: 'organisationId', sort_order: 'asc' }]);
    const service = TestBed.inject(OrganisationService);
    service.setOrganisationSearchString('Example');
    pbaServiceSpy.searchPbasWithPagination.and.returnValue(of({
      ...results, organisations: [{ ...results.organisations[0], organisationName: 'Page two firm' }]
    }));
    component.onPaginationHandler(2);
    fixture.detectChanges();

    const table: HTMLTableElement = fixture.nativeElement.querySelector('.govuk-table');
    const dateHeader = table.tHead.rows[0].cells[3];
    const dateButton = dateHeader.querySelector('button');
    expect(table.tBodies[0].textContent).toContain('Page two firm');
    expect(fixture.nativeElement.querySelector('.hmcts-pagination__item--active')?.textContent.trim()).toBe('2');
    const sortResult = new Subject<typeof results>();
    pbaServiceSpy.searchPbasWithPagination.and.returnValue(sortResult);
    dateButton.focus();
    dateButton.click();
    fixture.detectChanges();
    expect(document.activeElement).toBe(dateButton);
    expect(table.tBodies[0].rows.length).toBe(0);
    expect(table.tBodies[0].getAttribute('aria-busy')).toBe('true');
    expect(fixture.nativeElement.querySelector('xuilib-hmcts-pagination')).toBeNull();
    expect(dateHeader.getAttribute('aria-sort')).toBe('descending');
    const dateArrow = dateButton.querySelector('.registration-sort-arrow');
    expect(getComputedStyle(dateArrow, '::before').content).toBe('"▼"');
    expect(lastSearch()).toEqual({
      search_filter: 'active',
      drill_down_search: [{ field_name: 'pbaPendings', search_filter: 'Example' }],
      sorting_parameters: [{ sort_by: 'dateReceived', sort_order: 'desc' }],
      pagination_parameters: { page_number: 1, page_size: 10 }
    });
    sortResult.next(results);
    fixture.detectChanges();
    expect(document.activeElement).toBe(dateButton);
    expect(table.tBodies[0].textContent).toContain('Example firm');
    expect(table.tBodies[0].getAttribute('aria-busy')).toBeNull();
    expect(fixture.nativeElement.querySelector('.hmcts-pagination__item--active')?.textContent.trim()).toBe('1');

    pbaServiceSpy.searchPbasWithPagination.and.returnValue(of(results));
    component.onPaginationHandler(2);
    expect(lastSearch().pagination_parameters.page_number).toBe(2);
    expect(lastSearch().sorting_parameters).toEqual([{ sort_by: 'dateReceived', sort_order: 'desc' }]);
    table.tHead.rows[0].cells[0].querySelector('button').click();
    expect(lastSearch().sorting_parameters).toEqual([{ sort_by: 'organisationName', sort_order: 'asc' }]);

    service.resetPaginationParameters(true);
    service.setOrganisationSearchString('');
    fixture.detectChanges();
    expect(lastSearch()).toEqual({
      search_filter: 'active',
      drill_down_search: undefined,
      sorting_parameters: [{ sort_by: 'organisationId', sort_order: 'asc' }],
      pagination_parameters: { page_number: 1, page_size: 10 }
    });
    expect(table.querySelector('th[aria-sort]')).toBeNull();
    expect(getComputedStyle(dateArrow, '::before').content).toBe('"▲"');
    expect(getComputedStyle(dateArrow, '::after').content).toBe('"▼"');
  });
});
