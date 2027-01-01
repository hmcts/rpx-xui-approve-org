import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter, RouterLink } from '@angular/router';
import { ApproveOrganisationSuccessComponent } from './approve-organisation-success.component';

describe('Org Approval Success Component', () => {
  it('shows the approval confirmation and a link back to organisations', () => {
    TestBed.configureTestingModule({
      declarations: [ApproveOrganisationSuccessComponent],
      imports: [RouterLink],
      providers: [provideRouter([])]
    });
    const fixture = TestBed.createComponent(ApproveOrganisationSuccessComponent);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('h1').textContent.trim()).toBe('Organisation approved successfully');
    const backLink = fixture.debugElement.query(By.directive(RouterLink));
    expect(backLink.nativeElement.textContent.trim()).toBe('Back to organisations');
    expect(backLink.injector.get(RouterLink).urlTree?.toString()).toBe('/');
  });
});
