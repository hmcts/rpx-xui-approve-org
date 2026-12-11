import { expect, test } from '../page-objects/page.fixtures';
import { openAccessibilityMockApp, setupAccessibilityMockSession } from './helpers/accessibility-mock-session';
import { ACCESSIBILITY_APPROVALS_MOCK_STATE } from './test-data/accessibility-approvals.mock-data';
import { setupStandardOrganisationApprovalsApiMocks } from '../integration/mocks';

test.describe('SRT responsive organisation navigation @accessibility @interaction-states', () => {
  test('primary Organisations navigation remains visible and keyboard-operable at 320px', async ({ page, organisationApprovalsPage }) => {
    await page.setViewportSize({ width: 320, height: 740 });
    await setupAccessibilityMockSession(page);
    await setupStandardOrganisationApprovalsApiMocks(page, ACCESSIBILITY_APPROVALS_MOCK_STATE);
    await openAccessibilityMockApp(page, '/organisation/active');

    await expect(organisationApprovalsPage.heading).toBeVisible();
    await expect(organisationApprovalsPage.activeOrganisationsPanel).toBeVisible();
    const organisationsLink = page
      .locator('app-hmcts-primary-navigation')
      .getByRole('link', { name: 'Organisations', exact: true });
    await expect(organisationsLink).toBeVisible();
    await expect(organisationsLink).toHaveAttribute('aria-current', 'true');
    const navigationLinkBox = await organisationsLink.boundingBox();
    expect(navigationLinkBox).not.toBeNull();
    expect(navigationLinkBox!.x).toBeGreaterThanOrEqual(0);
    expect(navigationLinkBox!.x + navigationLinkBox!.width).toBeLessThanOrEqual(320);

    for (let tabPresses = 0; tabPresses < 12; tabPresses += 1) {
      await page.keyboard.press('Tab');
      if (await organisationsLink.evaluate((link) => link === document.activeElement)) {
        break;
      }
    }
    await expect(organisationsLink).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/organisation\/pending(?:[?#].*)?$/);
    await expect(organisationApprovalsPage.pendingOrganisationDataRows.first()).toBeVisible();
  });
});
