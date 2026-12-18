import { Component, OnDestroy, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { Router } from '@angular/router';
import { LoadingService } from '@hmcts/rpx-xui-common-lib';
import { merge, Observable, Subject, Subscription } from 'rxjs';
import { finalize, map, take, tap, withLatestFrom } from 'rxjs/operators';
import { SortOrder } from '../../../enums/sort-order';
import { PaginationParameter } from '../../../models/common/pagination.model';
import SortField from '../../../models/common/sort-field.model';
import { SearchPBARequest, SortParameter } from '../../../models/dtos';
import { SessionStorageService } from '../../../shared/services/session-storage.service';
import { handleFatalErrors, WILDCARD_SERVICE_DOWN } from '../../../shared/utils/handle-fatal-errors';
import { DrillDownSearch } from '../../models/DrillDownSearch';
import { OrganisationService, PbaService } from '../../services';
import { PBANumberModel, RenderableOrganisation } from './models';

const DEFAULT_SORT_FIELD = 'organisationId';
type PbaSortField = 'organisationName' | 'dateReceived';

@Component({
  selector: 'app-pending-pbas',
  templateUrl: './pending-pbas.component.html',
  styleUrls: ['../organisation-list/organisation-list.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false
})
export class PendingPBAsComponent implements OnInit, OnDestroy {
  public static PENDING_STATUS: string = 'pending';
  public sortedBy: SortField = { fieldName: DEFAULT_SORT_FIELD, order: SortOrder.ASC };
  public pagination: PaginationParameter;
  private readonly reloadResults = new Subject<void>();
  private organisationSearchSubscription: Subscription;
  private resetPaginationSubscription: Subscription;
  private searchRequestSubscription?: Subscription;
  public showSpinner$: Observable<boolean>;
  public pendingPBAsCount: number;
  public view: string = 'pending';
  public pbasLoaded: boolean = false;
  public sortLoading = false;
  public orgsWithPendingPBAs: RenderableOrganisation[];

  constructor(
    private readonly organisationService: OrganisationService,
    private readonly pbaService: PbaService,
    private readonly router: Router,
    protected loadingService: LoadingService,
    private readonly sessionStorageService: SessionStorageService
  ) {}

  public ngOnInit(): void {
    this.loadPendingPBAs();
  }

  private loadPendingPBAs(): void {
    this.resetPaginationSubscription = this.organisationService.paginationParametersReset().subscribe(({ resetSort }) => {
      this.resetPaginationParameters(resetSort);
    });

    const searchChanges = this.organisationService.organisationSearchStringChange();
    this.organisationSearchSubscription = merge(
      searchChanges.pipe(tap((searchString) => {
        this.sortLoading = false;
        this.sessionStorageService.setItem('searchString', searchString);
      })),
      this.reloadResults.pipe(withLatestFrom(searchChanges), map(([, searchString]) => searchString))
    ).subscribe((searchString) => {
      this.showSpinner$ = this.loadingService.isLoading;
      const loadingToken = this.loadingService.register();
      this.searchRequestSubscription?.unsubscribe();
      this.searchRequestSubscription = this.performSearchPagination('active', searchString).pipe(
        take(1),
        finalize(() => this.loadingService.unregister(loadingToken))
      ).subscribe({
        next: (result) => {
          this.orgsWithPendingPBAs = [];
          result.organisations.forEach((renderableOrganisation) => {
            this.orgsWithPendingPBAs.push({
              organisationId: renderableOrganisation.organisationIdentifier ? renderableOrganisation.organisationIdentifier : '',
              admin: [renderableOrganisation.superUser?.firstName, renderableOrganisation.superUser?.lastName].filter(Boolean).join(' '),
              name: renderableOrganisation ? renderableOrganisation.organisationName : '',
              pbaNumbers: renderableOrganisation ? renderableOrganisation.pbaNumbers : [],
              adminEmail: renderableOrganisation.superUser?.email ?? ''
            } as RenderableOrganisation);
          });
          this.pendingPBAsCount = result.total_records;
          this.pbasLoaded = true;
          this.sortLoading = false;
        },
        error: (error) => handleFatalErrors(error.status, this.router, WILDCARD_SERVICE_DOWN)
      });
    });
    this.resetPaginationParameters();
    this.organisationService.setOrganisationSearchString(this.sessionStorageService.getItem('searchString'));
  }

  public performSearchPagination(searchString, pbaSearch?: string): Observable<any> {
    const searchRequest = this.getSearchPBARequestPagination(searchString, pbaSearch);
    return this.pbaService.searchPbasWithPagination({ searchRequest, view: this.view });
  }

  public getSearchPBARequestPagination(searchString, pbaSearch?: string): SearchPBARequest {
    const drillDownSearch = pbaSearch ? [
      {
        field_name: 'pbaPendings',
        search_filter: pbaSearch
      } as DrillDownSearch
    ] : undefined;
    return {
      search_filter: searchString,
      sorting_parameters: [this.getSortParameter()],
      pagination_parameters: this.getPaginationParameter(),
      drill_down_search: drillDownSearch
    } as SearchPBARequest;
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

  public onPaginationHandler(pageNumber: number): void {
    this.pagination.page_number = pageNumber;
    if (this.sortedBy.fieldName !== DEFAULT_SORT_FIELD) {
      this.reloadResults.next();
      return;
    }
    this.organisationService.setOrganisationSearchString(this.sessionStorageService.getItem('searchString'));
  }

  public sortBy(fieldName: PbaSortField): void {
    let order = fieldName === 'dateReceived' ? SortOrder.DESC : SortOrder.ASC;
    if (this.sortedBy.fieldName === fieldName) {
      order = this.sortedBy.order === SortOrder.ASC ? SortOrder.DESC : SortOrder.ASC;
    }
    this.sortedBy = { fieldName, order };
    this.pagination.page_number = 1;
    this.sortLoading = true;
    this.reloadResults.next();
  }

  public ariaSort(fieldName: PbaSortField): 'ascending' | 'descending' | null {
    if (this.sortedBy.fieldName !== fieldName) {
      return null;
    }
    return this.sortedBy.order === SortOrder.ASC ? 'ascending' : 'descending';
  }

  /**
   * For a given set of PBA numbers, choose the earliest dateCreated.
   * @param pbaNumbers The numbers, each of which will have a dateCreated property.
   */
  public getReceivedDate(pbaNumbers: PBANumberModel[]): string {
    return pbaNumbers.reduce((currentEarliest: string, number: PBANumberModel) => {
      const epoch = Date.parse(number.dateCreated);
      const earliest = Date.parse(currentEarliest);
      if (epoch < earliest) {
        return new Date(epoch).toISOString();
      }
      return currentEarliest;
    }, new Date().toISOString());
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
