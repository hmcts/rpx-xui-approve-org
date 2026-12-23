import { Component, DestroyRef, EventEmitter, Input, OnInit, Output, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup } from '@angular/forms';
import { debounceTime } from 'rxjs/operators';
import { OrganisationUserSummary } from '../../models/organisation';

export type OrganisationUserStatusFilter = '' | 'ACTIVE' | 'PENDING' | 'SUSPENDED';

export interface OrganisationUserFilter {
  selectedUser: OrganisationUserSummary | null;
  status: OrganisationUserStatusFilter;
}

@Component({
  selector: 'app-organisation-user-filter',
  templateUrl: './organisation-user-filter.component.html',
  standalone: false
})
export class OrganisationUserFilterComponent implements OnInit {
  @Output() public readonly filterValues = new EventEmitter<OrganisationUserFilter>();

  public readonly minSearchCharacters = 3;
  public readonly userFilters = new FormGroup({
    name: new FormControl<string | OrganisationUserSummary>('', { nonNullable: true }),
    userStatus: new FormControl<OrganisationUserStatusFilter>('', { nonNullable: true })
  });

  public readonly userStatusConfig = {
    id: 'userStatus',
    label: 'Filter by status',
    classes: 'govuk-label--m',
    isHeading: true
  };

  public readonly userStatuses = [
    { id: 'all', value: '', label: 'All' },
    { id: 'active', value: 'ACTIVE', label: 'Active' },
    { id: 'pending', value: 'PENDING', label: 'Pending' },
    { id: 'suspended', value: 'SUSPENDED', label: 'Suspended' }
  ];

  @Input() public usersList: OrganisationUserSummary[] = [];
  public userSuggestions: OrganisationUserSummary[] = [];
  public searchingUsers = false;

  private readonly destroyRef = inject(DestroyRef);

  public ngOnInit(): void {
    const nameControl = this.userFilters.controls.name;
    const statusControl = this.userFilters.controls.userStatus;

    nameControl.valueChanges.pipe(
      debounceTime(300),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe((value) => this.updateSuggestions(value));

    nameControl.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.searchingUsers = false;
      this.userSuggestions = [];
      this.emitFilters();
    });
    statusControl.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.updateSuggestions(nameControl.value);
      this.emitFilters();
    });
  }

  public displayUser = (user: OrganisationUserSummary | string | null): string => {
    if (typeof user === 'string') {
      return user;
    }
    if (!user) {
      return '';
    }
    const name = this.fullName(user);
    return user.email ? `${name} (${user.email})` : name;
  };

  public filterUsers(searchTerm: string): OrganisationUserSummary[] {
    const term = searchTerm.trim().toLowerCase();
    const status = this.userFilters.controls.userStatus.value;

    return this.usersList.filter((user) => {
      const firstName = (user.firstName ?? '').toLowerCase();
      const lastName = (user.lastName ?? '').toLowerCase();
      const fullName = this.fullName(user).toLowerCase();
      const email = (user.email ?? '').toLowerCase();
      const matchesSearch = [firstName, lastName, fullName, email].some((value) => value.includes(term));
      const matchesStatus = !status || user.idamStatus?.toUpperCase() === status;
      return matchesSearch && matchesStatus;
    }).sort((a, b) => {
      const nameA = this.fullName(a).toLowerCase();
      const nameB = this.fullName(b).toLowerCase();
      return nameA.localeCompare(nameB) || (a.email ?? '').toLowerCase().localeCompare((b.email ?? '').toLowerCase());
    });
  }

  private updateSuggestions(value: string | OrganisationUserSummary): void {
    const term = typeof value === 'string' ? value.trim() : '';
    this.searchingUsers = term.length >= this.minSearchCharacters;
    this.userSuggestions = this.searchingUsers ? this.filterUsers(term) : [];
  }

  private emitFilters(): void {
    const { name, userStatus } = this.userFilters.getRawValue();
    this.filterValues.emit({
      selectedUser: typeof name === 'string' ? null : name,
      status: userStatus
    });
  }

  private fullName(user: OrganisationUserSummary): string {
    return [user.firstName, user.lastName].filter(Boolean).join(' ');
  }
}
