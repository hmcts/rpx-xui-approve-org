import { ChangeDetectorRef, Component, OnDestroy, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { Router } from '@angular/router';
import { LoadingService } from '@hmcts/rpx-xui-common-lib';
import { merge, Observable, Subject, Subscription } from 'rxjs';
import { finalize, map, take, tap, withLatestFrom } from 'rxjs/operators';
import { AppUtils } from '../../../app/utils/app-utils';
import { SortOrder } from '../../../enums/sort-order';
import { PaginationParameter } from '../../../models/common/pagination.model';
import SortField from '../../../models/common/sort-field.model';
import { SearchOrganisationRequest, SortParameter } from '../../../models/dtos';
import { SessionStorageService } from '../../../shared/services/session-storage.service';
import { handleFatalErrors, WILDCARD_SERVICE_DOWN } from '../../../shared/utils/handle-fatal-errors';
import { OrganisationVM } from '../../models/organisation';
import { OrganisationService } from '../../services';

const DEFAULT_SORT_FIELD = 'organisationId';
type OrganisationSortField = 'name' | 'dateReceived' | 'dateApproved' | 'status';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  template: ''
})
export abstract class OrganisationListComponent implements OnInit, OnDestroy {
  public searchString: string = '';
  public sortedBy: SortField = { fieldName: DEFAULT_SORT_FIELD, order: SortOrder.ASC };
  public pagination: PaginationParameter;
  public showSpinner$: Observable<boolean>;
  public organisationsLoaded: boolean = false;
  public sortLoading = false;
  private readonly reloadResults = new Subject<void>();
  private organisationSearchSubscription: Subscription;
  private resetPaginationSubscription: Subscription;
  private searchRequestSubscription?: Subscription;

  public view: string;
  public organisations: OrganisationVM[];
  public organisationCount: number;

  constructor(
    protected router: Router,
    protected ref: ChangeDetectorRef,
    protected organisationService: OrganisationService,
    protected loadingService: LoadingService,
    protected sessionStorageService: SessionStorageService
  ) {}

  public ngOnInit(): void {
    this.loadOrganisations();
  }

  private loadOrganisations(): void {
    this.resetPaginationSubscription = this.organisationService.paginationParametersReset().subscribe(({ resetSort }) => {
      this.resetPaginationParameters(resetSort);
    });

    const searchChanges = this.organisationService.organisationSearchStringChange();
    this.organisationSearchSubscription = merge(
      searchChanges.pipe(tap((searchString) => {
        this.organisationsLoaded = false;
        this.sortLoading = false;
        this.sessionStorageService.setItem('searchString', searchString);
      })),
      this.reloadResults.pipe(withLatestFrom(searchChanges), map(([, searchString]) => searchString))
    ).subscribe((searchString) => {
      this.showSpinner$ = this.loadingService.isLoading;
      const loadingToken = this.loadingService.register();
      this.searchRequestSubscription?.unsubscribe();
      this.searchRequestSubscription = this.performSearchPagination(searchString).pipe(
        take(1),
        finalize(() => this.loadingService.unregister(loadingToken))
      ).subscribe({
        next: (result) => {
          this.organisations = AppUtils.mapOrganisations(result.organisations);
          this.organisationCount = result.total_records;
          this.organisationsLoaded = true;
          this.sortLoading = false;
          this.ref.detectChanges();
        },
        error: (error) => handleFatalErrors(error.status, this.router, WILDCARD_SERVICE_DOWN)
      });
    });

    this.resetPaginationParameters();
    this.organisationService.setOrganisationSearchString(this.sessionStorageService.getItem('searchString'));
  }

  public performSearchPagination(searchString): Observable<any> {
    const searchRequest = this.getSearchOrganisationRequestPagination(searchString);
    return this.organisationService.searchOrganisationWithPagination({ searchRequest, view: this.view });
  }

  public getSearchOrganisationRequestPagination(searchString): SearchOrganisationRequest {
    return {
      search_filter: searchString,
      sorting_parameters: [this.getSortParameter()],
      pagination_parameters: this.getPaginationParameter()
    };
  }

  public getSortParameter(): SortParameter {
    return {
      sort_by: this.sortedBy.fieldName,
      sort_order: this.sortedBy.order
    };
  }

  public getPaginationParameter(): PaginationParameter {
    return { ...this.pagination };
  }

  public resetPaginationParameters(resetSort = false): void {
    this.pagination = {
      page_number: 1,
      page_size: 10
    };
    if (resetSort) {
      this.sortedBy = { fieldName: DEFAULT_SORT_FIELD, order: SortOrder.ASC };
    }
  }

  public sortBy(fieldName: OrganisationSortField): void {
    let order = fieldName === 'dateReceived' || fieldName === 'dateApproved' ? SortOrder.DESC : SortOrder.ASC;
    if (this.sortedBy.fieldName === fieldName) {
      order = this.sortedBy.order === SortOrder.ASC ? SortOrder.DESC : SortOrder.ASC;
    }
    this.sortedBy = { fieldName, order };
    this.pagination.page_number = 1;
    this.sortLoading = true;
    this.reloadResults.next();
  }

  public ariaSort(fieldName: OrganisationSortField): 'ascending' | 'descending' | null {
    if (this.sortedBy.fieldName !== fieldName) {
      return null;
    }
    return this.sortedBy.order === SortOrder.ASC ? 'ascending' : 'descending';
  }

  public onPaginationHandler(pageNumber: number): void {
    this.pagination.page_number = pageNumber;
    if (this.view === 'NEW' || this.sortedBy.fieldName !== DEFAULT_SORT_FIELD) {
      this.organisationsLoaded = false;
      this.reloadResults.next();
      return;
    }
    this.organisationService.setOrganisationSearchString(this.sessionStorageService.getItem('searchString'));
  }

  public ngOnDestroy(): void {
    this.searchRequestSubscription?.unsubscribe();
    if (this.organisationSearchSubscription) {
      this.organisationSearchSubscription.unsubscribe();
    }

    if (this.resetPaginationSubscription) {
      this.resetPaginationSubscription.unsubscribe();
    }
  }
}
