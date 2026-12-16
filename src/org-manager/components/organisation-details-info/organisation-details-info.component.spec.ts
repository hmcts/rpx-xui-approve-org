import { ComponentFixture, TestBed, waitForAsync } from '@angular/core/testing';
import { ReactiveFormsModule } from '@angular/forms';
import { By } from '@angular/platform-browser';
import { Title } from '@angular/platform-browser';
import { RouterModule } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { QuickLinksComponent } from '..';
import { OrganisationVM } from '../../models/organisation';
import { OrganisationAddressComponent } from '../organisation-address';
import { OrganisationDetailsInfoComponent } from './organisation-details-info.component';

describe('OrganisationDetailsInfoComponent', () => {
  let component: OrganisationDetailsInfoComponent;
  let fixture: ComponentFixture<OrganisationDetailsInfoComponent>;

  const mockOrgData: OrganisationVM = {
    name: 'Corp Plc',
    firstName: 'Glen Jason',
    lastName: 'Byrne',
    organisationId: 'ByrneLimited',
    addressLine1: '13 Berryfield drive, Finglas',
    addressLine2: '',
    townCity: '',
    county: '',
    pbaNumber: ['101010'],
    admin: 'Glen Byrne',
    status: 'PENDING',
    view: 'View',
    adminEmail: 'glen@byrne.com',
    dxNumber: [{}],
    postCode: '',
    accountDetails: [{
      account_number: 'PBA0088487',
      account_name: 'RAY NIXON BROWN',
      credit_limit: 5000,
      available_balance: 5000,
      status: 'Deleted',
      effective_date: '2019-12-22T19:30:55.000Z'
    }]
  };

  beforeEach(waitForAsync(() => {
    TestBed.configureTestingModule({
      imports: [RouterModule, RouterTestingModule.withRoutes([]), ReactiveFormsModule],
      declarations: [OrganisationDetailsInfoComponent, OrganisationAddressComponent, QuickLinksComponent],
      providers: [Title]
    })
      .compileComponents();
  }));

  beforeEach(() => {
    fixture = TestBed.createComponent(OrganisationDetailsInfoComponent);
    component = fixture.componentInstance;
    component.org = mockOrgData;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  [null, undefined, ''].forEach((admin) => {
    it(`should display organisation details when the administrator name is ${JSON.stringify(admin)}`, () => {
      component.org = { ...mockOrgData, admin, firstName: undefined, lastName: undefined, adminEmail: undefined };

      expect(() => component.ngOnChanges()).not.toThrow();
      fixture.detectChanges();

      expect(component.org.firstName).toBe('');
      expect(component.org.lastName).toBe('');
      expect(fixture.nativeElement.textContent).toContain('Corp Plc');
    });
  });

  it('should fall back to the administrator name when separate names are missing', () => {
    component.org = { ...mockOrgData, firstName: undefined, lastName: undefined };

    component.ngOnChanges();

    expect(component.org.firstName).toBe('Glen');
    expect(component.org.lastName).toBe('Byrne');
  });

  describe('approveOrganisation', () => {
    it('should show heading and titles', () => {
      const headingContent = fixture.debugElement.nativeElement.querySelector('h1.govuk-heading-xl').textContent;
      expect(headingContent).toContain('Approve organisation');
      const titles = fixture.debugElement.queryAll(By.css('h2.govuk-heading-m, [role="heading"][aria-level="2"].govuk-heading-m'))
        .map((heading) => heading.nativeElement.textContent.trim());
      expect(titles).toEqual(['Quick links', 'Organisation details', 'Administrator details']);
    });

    it('should show organisation details', () => {
      const nameContent = fixture.debugElement.nativeElement.querySelector('dd.govuk-summary-list__value').textContent;
      expect(nameContent).toContain('Corp Plc');
      const adressContent = fixture.debugElement.nativeElement.querySelector('app-org-address').textContent;
      expect(adressContent).toContain('13 Berryfield drive, Finglas');
      const rows = Array.from(fixture.nativeElement.querySelectorAll('.govuk-summary-list__row')) as HTMLElement[];
      const valueFor = (label: string) => rows.find((row) => row.querySelector('dt')?.textContent.trim() === label)
        ?.querySelector('dd.govuk-summary-list__value')?.textContent.trim();
      const firstName = valueFor('First name(s)');
      expect(firstName).toContain('Glen Jason');
      const lastName = valueFor('Last name');
      expect(lastName).toContain('Byrne');
      const mailContent = valueFor('Email address');
      expect(mailContent).toContain('glen@byrne.com');
      const pbaNumber = valueFor('PBA number');
      expect(pbaNumber).toContain('101010');
      const accountName = valueFor('Name on Liberata account');
      expect(accountName).toContain('RAY NIXON BROWN');
    });

    it('should display every regulator format for organisations and individuals', () => {
      const regulators = [
        { regulatorType: 'Other', regulatorName: 'Example regulator', organisationRegistrationNumber: 'OTHER-123' },
        { regulatorType: 'Not Applicable' },
        { regulatorType: 'Solicitors Regulation Authority', organisationRegistrationNumber: 'SRA-456' }
      ];
      fixture.componentRef.setInput('org', {
        ...mockOrgData,
        orgAttributes: ['regulators', 'individualRegulators'].flatMap((key) =>
          regulators.map((regulator, index) => ({ key: `${key}${index}`, value: JSON.stringify(regulator) })))
      });
      fixture.detectChanges();

      const rows = Array.from(fixture.nativeElement.querySelectorAll('.govuk-summary-list__row')) as HTMLElement[];
      for (const label of ['Regulatory organisation type', 'What regulator are you (as an individual) registered with?']) {
        const row = rows.find((item) => item.querySelector('dt')?.textContent.trim() === label);
        const values = Array.from(row.querySelectorAll('dd.govuk-summary-list__value > div'));
        expect(values.map((item) => item.textContent.replace(/\s+/g, ' ').trim())).toEqual([
          'Other: Example regulator ref: OTHER-123',
          'Not Applicable',
          'Solicitors Regulation Authority ref: SRA-456'
        ]);
      }
    });

    it('should call approveEvent when approve radio button click', () => {
      spyOn(component.approveEvent, 'emit').and.callThrough();
      const radioButton = fixture.debugElement.nativeElement.querySelector('#reason-0');
      radioButton.click();
      fixture.detectChanges();
      const submitButton = fixture.debugElement.nativeElement.querySelector('button[type="submit"]');
      submitButton.click();
      expect(component.formGroup.valid).toBe(true);
      expect(component.approveEvent.emit).toHaveBeenCalledWith(mockOrgData);
    });

    it('should call deleteEvent when approve radio button click', () => {
      spyOn(component.deleteEvent, 'emit').and.callThrough();
      const radioButton = fixture.debugElement.nativeElement.querySelector('#reason-1');
      radioButton.click();
      fixture.detectChanges();
      const submitButton = fixture.debugElement.nativeElement.querySelector('button[type="submit"]');
      submitButton.click();
      expect(component.formGroup.valid).toBe(true);
      expect(component.deleteEvent.emit).toHaveBeenCalledWith(mockOrgData);
    });

    it('should call reviewEvent when approve radio button click', () => {
      spyOn(component.reviewEvent, 'emit').and.callThrough();
      const radioButton = fixture.debugElement.nativeElement.querySelector('#reason-2');
      radioButton.click();
      fixture.detectChanges();
      const submitButton = fixture.debugElement.nativeElement.querySelector('button[type="submit"]');
      submitButton.click();
      expect(component.formGroup.valid).toBe(true);
      expect(component.reviewEvent.emit).toHaveBeenCalledWith(mockOrgData);
    });

    it('should call approveEvent.emit if there is organisation data.', () => {
      spyOn(component.approveEvent, 'emit').and.callThrough();
      component.approveOrganisation(mockOrgData);
      expect(component.approveEvent.emit).toHaveBeenCalledWith(mockOrgData);
    });

    it('should NOT call approveEvent.emit if there is no organisation data.', () => {
      spyOn(component.approveEvent, 'emit').and.callThrough();
      component.approveOrganisation(null);
      expect(component.approveEvent.emit).toHaveBeenCalledTimes(0);
    });
  });

  describe('deleteOrganisation', () => {
    it('should call deleteEvent.emit if there is organisation data.', () => {
      spyOn(component.deleteEvent, 'emit').and.callThrough();
      component.deleteOrganisation(mockOrgData);
      expect(component.deleteEvent.emit).toHaveBeenCalledWith(mockOrgData);
    });

    it('should NOT call deleteEvent.emit if there is no orgnisation data.', () => {
      spyOn(component.deleteEvent, 'emit').and.callThrough();
      component.deleteOrganisation(null);
      expect(component.deleteEvent.emit).toHaveBeenCalledTimes(0);
    });
  });
});
