import { TestBed } from '@angular/core/testing';
import { RoleService } from '@hmcts/rpx-xui-common-lib';
import { StoreModule } from '@ngrx/store';
import { firstValueFrom } from 'rxjs';
import { UserApprovalGuard } from './users-approval.guard';

describe('UserApprovalGuard', () => {
  let roleService: RoleService;
  let userApprovalGuard: UserApprovalGuard;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [StoreModule.forRoot({})]
    });

    roleService = TestBed.inject(RoleService);
    userApprovalGuard = TestBed.inject(UserApprovalGuard);
  });

  it('should wait for the session roles and allow the approval role', async () => {
    const canActivate = firstValueFrom(userApprovalGuard.canActivate());
    roleService.roles = ['xui-approver-userdata'];

    expect(await canActivate).toBeTrue();
  });

  it('should require the exact approval role', async () => {
    roleService.roles = ['xui-approver-userdata-extra'];

    expect(await firstValueFrom(userApprovalGuard.isUserApprovalRole())).toBeFalse();
  });

  it('should redirect to pending organisations when the approval role is absent', async () => {
    roleService.roles = [];
    spyOn(userApprovalGuard, 'redirectToPendingOrgs').and.callThrough();

    expect(await firstValueFrom(userApprovalGuard.canActivate())).toBeFalse();
    expect(userApprovalGuard.redirectToPendingOrgs).toHaveBeenCalled();
  });
});
