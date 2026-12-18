import { Component } from '@angular/core';
import { RoleService } from '@hmcts/rpx-xui-common-lib';
import { Observable, of } from 'rxjs';
import { catchError, switchMap } from 'rxjs/operators';
import { AuthService } from '../../../services/auth/auth.service';

@Component({
  selector: 'app-sitemap',
  templateUrl: './sitemap.component.html',
  standalone: false
})
export class SitemapComponent {
  public readonly roles$: Observable<string[]>;

  constructor(authService: AuthService, roleService: RoleService) {
    this.roles$ = authService.isAuthenticated().pipe(
      switchMap((authenticated) => authenticated ? roleService.roles$ : of([])),
      catchError(() => of([]))
    );
  }
}
