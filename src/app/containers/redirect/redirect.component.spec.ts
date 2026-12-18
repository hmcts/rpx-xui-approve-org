import { RoleService } from '@hmcts/rpx-xui-common-lib';
import { RedirectComponent } from './redirect.component';

describe('RedirectComponent', () => {
  let roleService: RoleService;
  let router: jasmine.SpyObj<any>;
  let component: RedirectComponent;

  beforeEach(() => {
    roleService = new RoleService();
    router = jasmine.createSpyObj('router', ['navigate']);
    component = new RedirectComponent(roleService, router);
  });

  it('should wait for session roles and prefer organisation for users with both roles', () => {
    component.ngOnInit();
    expect(router.navigate).not.toHaveBeenCalled();

    roleService.roles = ['prd-admin', 'cwd-admin'];
    expect(router.navigate).toHaveBeenCalledOnceWith(['organisation']);
  });

  it('should redirect a staff administrator to caseworker details', () => {
    roleService.roles = ['cwd-admin'];
    component.ngOnInit();

    expect(router.navigate).toHaveBeenCalledOnceWith(['caseworker-details']);
  });

  it('should stay on the current route when no role matches', () => {
    roleService.roles = ['other-role'];
    component.ngOnInit();

    expect(router.navigate).not.toHaveBeenCalled();
  });
});
