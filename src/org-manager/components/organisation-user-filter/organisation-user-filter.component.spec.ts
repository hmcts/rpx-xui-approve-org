import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { ReactiveFormsModule } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { OrganisationUserSummary } from '../../models/organisation';
import { OrganisationUserFilter, OrganisationUserFilterComponent } from './organisation-user-filter.component';

describe('OrganisationUserFilterComponent', () => {
  const activeUser: OrganisationUserSummary = {
    userIdentifier: 'active-user',
    firstName: 'Priya',
    lastName: 'Shah',
    email: 'p.shah@example.com',
    idamStatus: 'ACTIVE'
  };
  const pendingUser: OrganisationUserSummary = {
    userIdentifier: 'pending-user',
    firstName: 'Maya',
    lastName: 'Shah',
    email: 'm.shah@example.com',
    idamStatus: 'PENDING'
  };
  const suspendedUser: OrganisationUserSummary = {
    userIdentifier: 'suspended-user',
    firstName: 'Taylor',
    lastName: 'Lewis',
    email: 't.lewis@example.net',
    idamStatus: 'SUSPENDED'
  };

  let component: OrganisationUserFilterComponent;
  let fixture: ComponentFixture<OrganisationUserFilterComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [OrganisationUserFilterComponent],
      imports: [MatAutocompleteModule, ReactiveFormsModule],
      schemas: [CUSTOM_ELEMENTS_SCHEMA]
    }).compileComponents();

    fixture = TestBed.createComponent(OrganisationUserFilterComponent);
    component = fixture.componentInstance;
    component.usersList = [activeUser, pendingUser, suspendedUser];
    fixture.detectChanges();
  });

  it('debounces suggestions and matches first name, last name, full name and email case-insensitively', fakeAsync(() => {
    const name = component.userFilters.controls.name;

    name.setValue('Pr');
    tick(300);
    expect(component.userSuggestions).toEqual([]);

    name.setValue(' PRI ');
    tick(299);
    expect(component.userSuggestions).toEqual([]);
    tick(1);
    expect(component.userSuggestions).toEqual([activeUser]);

    name.setValue('SHAH');
    tick(300);
    expect(component.userSuggestions).toEqual([pendingUser, activeUser]);

    name.setValue('Maya Shah');
    tick(300);
    expect(component.userSuggestions).toEqual([pendingUser]);

    name.setValue('EXAMPLE.NET');
    tick(300);
    expect(component.userSuggestions).toEqual([suspendedUser]);
  }));

  it('limits suggestions to the selected status', fakeAsync(() => {
    component.userFilters.controls.userStatus.setValue('PENDING');
    component.userFilters.controls.name.setValue('shah');
    tick(300);

    expect(component.userSuggestions).toEqual([pendingUser]);
  }));

  it('emits the selected user and status, and clears the selected user when the input is edited', () => {
    const filters: OrganisationUserFilter[] = [];
    component.filterValues.subscribe((value) => filters.push(value));

    component.userFilters.controls.name.setValue(activeUser);
    component.userFilters.controls.userStatus.setValue('ACTIVE');
    component.userFilters.controls.name.setValue('Priya');

    expect(filters).toEqual([
      { selectedUser: activeUser, status: '' },
      { selectedUser: activeUser, status: 'ACTIVE' },
      { selectedUser: null, status: 'ACTIVE' }
    ]);
  });
});
