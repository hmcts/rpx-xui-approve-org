import { Location } from '@angular/common';
import { Component, DestroyRef, OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { Store } from '@ngrx/store';
import { filter, map, take } from 'rxjs/operators';
import { AuthService } from '../../../services/auth/auth.service';
import { GetUserDetails, getAppState, getUserDetailsError, State } from '../../store';
import { UserDetailsError } from '../../store/reducers/app.reducer';

@Component({
  selector: 'app-redirect',
  template: `
    <main class="govuk-width-container" *ngIf="userDetailsError$ | async as error">
      <h1 class="govuk-heading-l">
        {{ error === 'unauthenticated' ? 'Your session has ended' : 'There was a problem loading your account' }}
      </h1>
      <button class="govuk-button" type="button" (click)="retry(error)">
        {{ error === 'unauthenticated' ? 'Sign in again' : 'Try again' }}
      </button>
    </main>
  `,
  standalone: false
})
export class RedirectComponent implements OnInit {
  public readonly userDetailsError$ = this.store.select(getUserDetailsError);

  constructor(
    private readonly store: Store<State>,
    private readonly router: Router,
    private readonly location: Location,
    private readonly authService: AuthService,
    private readonly destroyRef: DestroyRef
  ) {}

  public ngOnInit(): void {
    this.store.select(getAppState).pipe(
      map(({ loading, userDetails }) => loading ? null : userDetails),
      filter((userDetails) => userDetails !== null),
      take(1),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(({ roles }) => {
      const returnUrl = (this.location.getState() as { returnUrl?: string } | null)?.returnUrl;
      if (returnUrl) {
        void this.router.navigateByUrl(returnUrl, { replaceUrl: true });
        return;
      }
      void this.router.navigate([this.getRedirectUrl(roles)]);
    });
  }

  public retry(error: UserDetailsError): void {
    if (error === 'unauthenticated') {
      this.authService.loginRedirect();
      return;
    }
    this.store.dispatch(new GetUserDetails());
  }

  private getRedirectUrl(roles: string[]): string {
    if (roles.includes('prd-admin')) {
      return 'organisation';
    }
    if (roles.includes('cwd-admin')) {
      return 'caseworker-details';
    }
    return '/not-authorised';
  }
}
