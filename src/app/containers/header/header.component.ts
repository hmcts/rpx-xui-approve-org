import { Component, EventEmitter, OnInit, Output } from '@angular/core';
import { select, Store } from '@ngrx/store';
import { RoleService } from '@hmcts/rpx-xui-common-lib';
import { combineLatest, Observable } from 'rxjs';
import { AppConstants } from 'src/app/app.constants';
import { AppUtils } from 'src/app/utils/app-utils';
import * as fromRoot from '../../store';

@Component({
  selector: 'app-header',
  templateUrl: './header.component.html',
  styleUrls: ['./header.component.scss'],
  standalone: false
})
export class HeaderComponent implements OnInit {
  public navItems: fromRoot.NavItem[];
  public navigations;
  public serviceName;
  @Output() public navigate = new EventEmitter<string>();

  public isUserLoggedIn$: Observable<boolean>;
  public isBrandedHeader = false;

  constructor(public readonly store: Store<fromRoot.State>,
              private readonly roleService: RoleService) {}

  public ngOnInit(): void {
    combineLatest([
      this.store.pipe(select(fromRoot.getRouterState)),
      this.roleService.roles$
    ]).subscribe(([rootState, roles]) => {
      this.navItems = AppUtils.getNavItemsBasedOnRole(AppConstants.ROLES_BASED_NAV, roles);
      if (rootState) {
        this.updateNavItems(rootState.state.url);
      }
    });

    this.serviceName = {
      name: 'Approve organisation',
      url: '/'
    };
    this.navigations = {
      label: 'Account navigation',
      items: [{
        text: 'Profile',
        href: '/profile'
      }, {
        text: 'Sign out',
        href: '/auth/logout',
        emit: 'sign-out'
      }]
    };
  }

  public updateNavItems(url): void {
    if (this.navItems) {
      this.navItems = this.navItems.map((item) => {
        return {
          ...item,
          active: item.href === url
        };
      });
    }
  }

  public onNavigate(event) {
    this.navigate.emit(event);
  }
}
