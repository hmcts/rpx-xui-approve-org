import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed, waitForAsync } from '@angular/core/testing';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { ExuiCommonLibModule } from '@hmcts/rpx-xui-common-lib';
import { OrganisationService } from '../../services';
import { SearchOrganisationsFormComponent } from './search-organisations-form.component';
import { RpxTranslationService } from 'rpx-xui-translation';
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';

describe('SearchOrganisationsFormComponent', () => {
  let component: SearchOrganisationsFormComponent;
  let fixture: ComponentFixture<SearchOrganisationsFormComponent>;
  const translationMockService = jasmine.createSpyObj('translationMockService', ['translate', 'getTranslation$']);

  beforeEach(waitForAsync(() => {
    TestBed.configureTestingModule({
      declarations: [SearchOrganisationsFormComponent],
      imports: [FormsModule, ReactiveFormsModule, ExuiCommonLibModule],
      providers: [OrganisationService, { provide: RpxTranslationService, useValue: translationMockService }, provideHttpClient(withXhr(), withInterceptorsFromDi()), provideHttpClientTesting()]
    })
      .compileComponents();
  }));

  beforeEach(() => {
    fixture = TestBed.createComponent(SearchOrganisationsFormComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should call the output submitForm when onSubmit is called', () => {
    spyOn(component.submitForm, 'emit').and.callThrough();
    component.searchOrgForm.controls.search.setValue('test');
    component.onSubmit();
    expect(component.submitForm.emit).toHaveBeenCalledWith('test');
  });

  it('clears the search and emits the Reset event', () => {
    spyOn(component.resetForm, 'emit').and.callThrough();
    spyOn(component.submitForm, 'emit').and.callThrough();
    component.searchOrgForm.controls.search.setValue('test');
    component.onReset();
    expect(component.searchOrgForm.controls.search.value).toBe('');
    expect(component.resetForm.emit).toHaveBeenCalledTimes(1);
    expect(component.submitForm.emit).not.toHaveBeenCalled();
  });
});
