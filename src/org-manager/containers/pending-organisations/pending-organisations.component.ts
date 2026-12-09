import { ChangeDetectorRef, Component, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { LoadingService } from '@hmcts/rpx-xui-common-lib';
import { SortOrder } from '../../../enums/sort-order';
import { SessionStorageService } from '../../../shared/services/session-storage.service';
import { OrganisationService } from '../../services';
import { OrganisationListComponent } from './../organisation-list/organisation-list.component';

type RegistrationSortField = 'name' | 'dateReceived' | 'status';

@Component({
  selector: 'app-pending-overview-component',
  templateUrl: './pending-organisations.component.html',
  styleUrls: ['../organisation-list/organisation-list.component.scss'],
  standalone: false
})
export class PendingOrganisationsComponent extends OrganisationListComponent implements OnInit {
  constructor(
    protected router: Router,
    protected ref: ChangeDetectorRef,
    protected organisationService: OrganisationService,
    protected loadingService: LoadingService,
    protected sessionStorageService: SessionStorageService
  ) {
    super(router, ref, organisationService, loadingService, sessionStorageService);
  }

  public ngOnInit(): void {
    this.view = 'NEW';
    super.ngOnInit();
  }

  public sortBy(fieldName: RegistrationSortField): void {
    let order = fieldName === 'dateReceived' ? SortOrder.DESC : SortOrder.ASC;
    if (this.sortedBy.fieldName === fieldName) {
      order = this.sortedBy.order === SortOrder.ASC ? SortOrder.DESC : SortOrder.ASC;
    }
    this.sortedBy = { fieldName, order };
    this.pagination.page_number = 1;
    this.reloadResults.next();
  }

  public ariaSort(fieldName: RegistrationSortField): 'ascending' | 'descending' | null {
    if (this.sortedBy.fieldName !== fieldName) {
      return null;
    }
    return this.sortedBy.order === SortOrder.ASC ? 'ascending' : 'descending';
  }

  public override onPaginationHandler(pageNumber: number): void {
    this.pagination.page_number = pageNumber;
    this.organisationsLoaded = false;
    this.reloadResults.next();
  }
}
