import { expect, test } from '../page-objects/page.fixtures';
import { openAccessibilityMockApp, setupAccessibilityMockSession } from './helpers/accessibility-mock-session';
import { ACCESSIBILITY_APPROVALS_MOCK_STATE } from './test-data/accessibility-approvals.mock-data';
import { setupStandardOrganisationApprovalsApiMocks } from '../integration/mocks';

test.describe('SRT responsive organisation navigation @accessibility @interaction-states', () => {
  test('primary Organisations navigation remains visible and keyboard-operable at 320px', async ({ page, organisationApprovalsPage }) => {
    await page.setViewportSize({ width: 320, height: 740 });
    await setupAccessibilityMockSession(page);
    await setupStandardOrganisationApprovalsApiMocks(page, ACCESSIBILITY_APPROVALS_MOCK_STATE);
    await openAccessibilityMockApp(page);

    await expect(organisationApprovalsPage.heading).toBeVisible();
    await expect(organisationApprovalsPage.pendingOrganisationDataRows.first()).toBeVisible();
    const organisationsLink = page
      .locator('app-hmcts-primary-navigation')
      .getByRole('link', { name: 'Organisations', exact: true });
    await expect(organisationsLink).toBeVisible();
    await expect(organisationsLink).toHaveAttribute('aria-current', 'true');
    const navigationLinkBox = await organisationsLink.boundingBox();
    expect(navigationLinkBox).not.toBeNull();
    expect(navigationLinkBox!.x).toBeGreaterThanOrEqual(0);
    expect(navigationLinkBox!.x + navigationLinkBox!.width).toBeLessThanOrEqual(320);

    await organisationsLink.focus();
    await expect(organisationsLink).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(organisationApprovalsPage.heading).toBeVisible();
  });
});
