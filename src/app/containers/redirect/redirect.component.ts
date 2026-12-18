import { Component, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { RoleService } from '@hmcts/rpx-xui-common-lib';
import { take } from 'rxjs/operators';

@Component({
  selector: 'app-redirect',
  template: '',
  standalone: false
})
export class RedirectComponent implements OnInit {
  constructor(private readonly roleService: RoleService,
            private readonly router: Router
  ) {}

  public ngOnInit() {
    this.roleService.roles$.pipe(take(1)).subscribe((roles) => {
      const url = this.getRedirectUrl(roles);
      if (url) {
        this.router.navigate([url]);
      }
    });
  }

  public getRedirectUrl(roles: string[]): string | null {
    if (roles.includes('prd-admin')) {
      return 'organisation';
    }
    if (roles.includes('cwd-admin')) {
      return 'caseworker-details';
    }
    return null;
  }
}
