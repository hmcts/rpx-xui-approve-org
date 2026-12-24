import { Component, EventEmitter, Input, OnDestroy, OnInit, Output, ChangeDetectionStrategy } from '@angular/core';
import { FormControl, FormGroup } from '@angular/forms';
import { Subscription } from 'rxjs';
import { SessionStorageService } from '../../../shared/services/session-storage.service';
import { OrganisationService } from '../../services';

@Component({
  selector: 'app-search-organisations-form',
  templateUrl: './search-organisations-form.component.html',
  styleUrls: ['./search-organisations-form.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false
})
export class SearchOrganisationsFormComponent implements OnInit, OnDestroy {
  @Input() public searchString: string;
  @Output() public submitForm = new EventEmitter();
  @Output() public resetForm = new EventEmitter<void>();
  private subscription: Subscription;
  public searchOrgForm: FormGroup;
  constructor(
    protected organisationService: OrganisationService,
    private readonly sessionStorageService: SessionStorageService
  ) {}

  public ngOnInit(): void {
    this.searchOrgForm = new FormGroup({
      search: new FormControl(this.searchString)
    });

    this.subscription = this.organisationService.organisationSearchStringChange().subscribe(
      (searchString) => {
        this.searchOrgForm.controls.search.setValue(searchString);
      }
    );
  }

  public onSubmit(): void {
    if (this.searchOrgForm.valid) {
      this.submitForm.emit(this.searchOrgForm.controls.search.value);
    }
  }

  public onSearchChange(): void {
    if (this.searchOrgForm.valid) {
      this.sessionStorageService.setItem('searchString', this.searchOrgForm.controls.search.value);
    }
  }

  public onReset(): void {
    this.searchOrgForm.controls.search.setValue('');
    this.resetForm.emit();
  }

  public ngOnDestroy(): void {
    if (this.subscription) {
      this.subscription.unsubscribe();
    }
  }
}
