import {
  openAccessibilityMockApp,
  setupAccessibilityMockSession
} from '../accessibility/helpers/accessibility-mock-session';
import { expect, test } from '../page-objects/page.fixtures';
import { setupNavigationLinksIntegrationPage } from './helpers/navigation-links.helpers';
import { createMockOrganisationUser } from './mocks';

test('Filters all organisation users and opens results with their existing details', {
  tag: ['@search', '@positive']
}, async ({ page, organisationApprovalsPage }) => {
  const activeUser = createMockOrganisationUser({
    userIdentifier: 'active-user', firstName: 'Zoe', lastName: 'Walden', email: 'z.walden@example.net',
    roles: ['pui-case-manager']
  });
  const pendingUser = createMockOrganisationUser({
    userIdentifier: 'pending-user', firstName: 'Jordan', lastName: 'Pending', email: 'jordan@example.com',
    idamStatus: 'PENDING'
  });
  const suspendedUser = createMockOrganisationUser({
    userIdentifier: 'suspended-user', firstName: 'Robin', lastName: 'Suspended', email: 'robin@example.com',
    idamStatus: 'SUSPENDED'
  });
  const users = [
    ...Array.from({ length: 51 }, (_, index) => createMockOrganisationUser({
      userIdentifier: `user-${index}`, firstName: `Caseworker ${index + 1}`, email: `user-${index}@example.com`
    })),
    activeUser, pendingUser, suspendedUser
  ];
  const detailsRequests: string[] = [];

  const approverRoles = ['prd-admin', 'xui-approver-userdata'];
  await setupAccessibilityMockSession(page, approverRoles);
  const { activeOrganisationId } = await setupNavigationLinksIntegrationPage(page, { authenticate: false });
  await page.route('**/api/user/details', (route) => route.fulfill({
    json: { userId: 'mock-approver', email: 'approver@example.com', orgId: activeOrganisationId, roles: approverRoles }
  }));
  await page.route('**/api/allUserListWithoutRoles?usersOrgId=**', (route) => route.fulfill({
    json: { users: users.map(({ userIdentifier, firstName, lastName, email, idamStatus }) =>
      ({ userIdentifier, firstName, lastName, email, idamStatus })) }
  }));
  await page.route('**/api/organisations?usersOrgId=**', (route) => {
    const params = new URL(route.request().url()).searchParams;
    const userIdentifier = params.get('userIdentifier');
    if (userIdentifier) {
      detailsRequests.push(userIdentifier);
      return route.fulfill({ json: { users: users.filter((user) => user.userIdentifier === userIdentifier) } });
    }
    const offset = Number(params.get('page')) * 50;
    return route.fulfill({ json: { users: users.slice(offset, offset + 50) } });
  });

  const detailsPath = `/organisation-details/${activeOrganisationId}`;
  const name = page.getByRole('combobox', { name: 'Filter by name' });
  const status = page.getByRole('combobox', { name: 'Filter by status' });
  const rows = organisationApprovalsPage.usersTableRows;

  await test.step('Find a user on another page by email and select them with the keyboard', async () => {
    await openAccessibilityMockApp(page, detailsPath);
    await organisationApprovalsPage.openUsersTab();
    await expect(rows).toHaveCount(50);
    await expect(rows.filter({ hasText: 'Zoe Walden' })).toHaveCount(0);
    await name.fill('Z.');
    await expect(page.getByRole('option', { name: /Zoe Walden/ })).toHaveCount(0);
    await name.fill('Z.WALDEN');
    await expect(page.getByRole('option', { name: 'Zoe Walden (z.walden@example.net)' })).toBeVisible();
    await name.press('ArrowDown');
    await name.press('Enter');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('Zoe Walden');
    await name.clear();
    await expect(rows).toHaveCount(50);
    await expect(rows.filter({ hasText: 'Zoe Walden' })).toHaveCount(0);
  });

  await test.step('Filter by status across pages and keep the controls available on an empty result', async () => {
    await status.selectOption({ label: 'Active' });
    await organisationApprovalsPage.usersList.getByText(/^Next/).click();
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: 'Zoe Walden' })).toBeVisible();
    await expect(page.getByText('Showing 51 to 52 of 52 results')).toBeVisible();
    await name.fill('Walden');
    await expect(page.getByRole('option', { name: 'Zoe Walden (z.walden@example.net)' })).toBeVisible();
    await name.press('ArrowDown');
    await name.press('Enter');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('Zoe Walden');
    await status.selectOption({ label: 'Pending' });
    await expect(page.getByText('No users matching Name/Status')).toBeVisible();
    await name.clear();
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('Jordan Pending');
    await status.selectOption({ label: 'Suspended' });
    await expect(rows.first()).toContainText('Robin Suspended');
    await status.selectOption({ label: 'All' });
    await expect(rows).toHaveCount(50);

    await status.selectOption({ label: 'Suspended' });
    await organisationApprovalsPage.subNavigation.getByText('Organisation details', { exact: true }).click();
    await organisationApprovalsPage.openUsersTab();
    await expect(status).toHaveValue('');
    await expect(rows).toHaveCount(50);
  });

  await test.step('Open filtered active and pending users with their permissions and resend action', async () => {
    await status.selectOption({ label: 'Active' });
    await name.fill('Walden');
    await page.getByRole('option', { name: /Zoe Walden/ }).click();
    await rows.getByText('Zoe Walden', { exact: true }).click();
    await expect(page).toHaveURL(/\/user-details$/);
    await expect(page.getByText('Manage cases', { exact: true })).toBeVisible();

    await openAccessibilityMockApp(page, detailsPath);
    await organisationApprovalsPage.openUsersTab();
    await expect(status).toHaveValue('');
    await expect(name).toHaveValue('');
    await status.selectOption({ label: 'Pending' });
    await rows.getByText('Jordan Pending', { exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Pending user details' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Resend invitation' })).toBeVisible();
    expect(detailsRequests).toEqual([activeUser.userIdentifier, pendingUser.userIdentifier]);
  });
});
