import { test, expect } from '../page-objects/page.fixtures';
import {
  activeListUrlPattern,
  pendingListUrlPattern,
  setupNavigationLinksIntegrationPage
} from './helpers/navigation-links.helpers';

test.describe(
  'Playwright integration: organisation backlink navigation',
  {
    tag: ['@nav-links', '@positive']
  },
  () => {
    test('Pending org details back link returns to pending list', async ({ page, organisationApprovalsPage }) => {
      const { pendingOrganisationId, pendingOrganisationName } = await setupNavigationLinksIntegrationPage(page);

      await test.step('Open pending organisation details', async () => {
        await expect(organisationApprovalsPage.heading).toBeVisible();
        await expect(organisationApprovalsPage.tabPanel).toBeVisible();
        await expect(organisationApprovalsPage.pendingOrganisationRowByName(pendingOrganisationName)).toBeVisible();
        await organisationApprovalsPage.openFirstPendingOrganisation();
        await expect(page).toHaveURL(new RegExp(`/organisation-details/${pendingOrganisationId}`));
        await expect(organisationApprovalsPage.detailsPanel).toBeVisible();
      });

      await test.step('Use back link to return to pending list', async () => {
        await organisationApprovalsPage.clickBackLink();
        await expect(page).toHaveURL(pendingListUrlPattern);
        await expect(organisationApprovalsPage.pendingOrganisationRowByName(pendingOrganisationName)).toBeVisible();
      });
    });

    test('Active org details back link returns to active list', async ({ page, organisationApprovalsPage }) => {
      const { activeOrganisationId, activeOrganisationName } = await setupNavigationLinksIntegrationPage(page);

      await test.step('Open active organisation details', async () => {
        await organisationApprovalsPage.openActiveOrganisationsTab();
        await expect(organisationApprovalsPage.heading).toBeVisible();
        await expect(organisationApprovalsPage.tabPanel).toBeVisible();
        await expect(organisationApprovalsPage.activeOrganisationRowByText(activeOrganisationName)).toBeVisible();
        await organisationApprovalsPage.openFirstActiveOrganisation();
        await expect(page).toHaveURL(new RegExp(`/organisation-details/${activeOrganisationId}`));
        await expect(organisationApprovalsPage.detailsPanel).toBeVisible();
      });

      await test.step('Use back link to return to active list', async () => {
        await organisationApprovalsPage.clickBackLink();
        await expect(page).toHaveURL(activeListUrlPattern);
        await expect(organisationApprovalsPage.activeOrganisationRowByText(activeOrganisationName)).toBeVisible();
      });
    });

    test('Active organisation tabs are reachable and operable with the keyboard', async ({ page, organisationApprovalsPage }) => {
      const { activeOrganisationId } = await setupNavigationLinksIntegrationPage(page);
      await organisationApprovalsPage.openActiveOrganisationsTab();
      await organisationApprovalsPage.openFirstActiveOrganisation();
      await expect(organisationApprovalsPage.detailsPanel).toBeVisible();
      await page.reload();
      await expect(organisationApprovalsPage.detailsPanel).toBeVisible();

      const organisationDetailsTab = page.locator('#organisation-details-tab');
      const usersTab = page.locator('#users-tab');
      let activeTabReached = false;

      for (let tabPress = 0; tabPress < 40 && !activeTabReached; tabPress += 1) {
        await page.keyboard.press('Tab');
        activeTabReached = await organisationDetailsTab.evaluate((tab) => tab === document.activeElement);
      }

      expect(activeTabReached).toBe(true);
      await expect(organisationDetailsTab).toBeFocused();
      await page.keyboard.press('ArrowRight');
      await expect(usersTab).toBeFocused();
      await expect(usersTab).toHaveAttribute('aria-selected', 'true');
      await page.keyboard.press('ArrowLeft');
      await expect(organisationDetailsTab).toBeFocused();
      await expect(organisationDetailsTab).toHaveAttribute('aria-selected', 'true');
      expect(page.url()).toContain(`/organisation-details/${activeOrganisationId}`);
    });

    test('Confirm decision back link returns to pending details', async ({ page, organisationApprovalsPage }) => {
      const { pendingOrganisationId, pendingOrganisationName } = await setupNavigationLinksIntegrationPage(page);

      await test.step('Open pending organisation details', async () => {
        await expect(organisationApprovalsPage.heading).toBeVisible();
        await expect(organisationApprovalsPage.tabPanel).toBeVisible();
        await expect(organisationApprovalsPage.pendingOrganisationRowByName(pendingOrganisationName)).toBeVisible();
        await organisationApprovalsPage.openFirstPendingOrganisation();
        await expect(page).toHaveURL(new RegExp(`/organisation-details/${pendingOrganisationId}`));
        await expect(organisationApprovalsPage.detailsPanel).toBeVisible();
      });

      await test.step('Open confirm decision page', async () => {
        await organisationApprovalsPage.chooseDecision('Approve it');
        await organisationApprovalsPage.submitDecision();

        await expect(organisationApprovalsPage.confirmDecisionHeading).toBeVisible();
        await expect(page).toHaveURL(/\/approve-organisations(?:\/?|\?.*)$/);
      });

      await test.step('Use back link to return to pending details', async () => {
        await organisationApprovalsPage.clickBackLink();
        await expect(page).toHaveURL(new RegExp(`/organisation-details/${pendingOrganisationId}`));
        await expect(organisationApprovalsPage.detailsPanel).toBeVisible();
      });
    });

    test('Delete confirm page back link returns to active details', async ({ page, organisationApprovalsPage }) => {
      const { activeOrganisationId, activeOrganisationName } = await setupNavigationLinksIntegrationPage(page);

      await test.step('Open active organisation details', async () => {
        await organisationApprovalsPage.openActiveOrganisationsTab();
        await expect(organisationApprovalsPage.heading).toBeVisible();
        await expect(organisationApprovalsPage.tabPanel).toBeVisible();
        await expect(organisationApprovalsPage.activeOrganisationRowByText(activeOrganisationName)).toBeVisible();
        await organisationApprovalsPage.openFirstActiveOrganisation();
        await expect(page).toHaveURL(new RegExp(`/organisation-details/${activeOrganisationId}`));
        await expect(organisationApprovalsPage.detailsPanel).toBeVisible();
        await expect(organisationApprovalsPage.deleteOrganisationDetailsButton).toBeVisible();
      });

      await test.step('Open delete confirmation page', async () => {
        await organisationApprovalsPage.deleteActiveOrganisation();
        await expect(organisationApprovalsPage.confirmDecisionHeading).toBeVisible();
        await expect(page).toHaveURL(/\/delete-organisation(?:\/?|\?.*)$/);
      });

      await test.step('Use back link to return to active details', async () => {
        await organisationApprovalsPage.clickBackLink();
        await expect(page).toHaveURL(new RegExp(`/organisation-details/${activeOrganisationId}`));
        await expect(organisationApprovalsPage.detailsPanel).toBeVisible();
      });
    });

    test('Back from Users returns to the same active organisation before returning to the active list', async ({
      page,
      organisationApprovalsPage
    }) => {
      const { pendingOrganisationId, pendingOrganisationName, activeOrganisationId, activeOrganisationName } =
        await setupNavigationLinksIntegrationPage(page);
      const activeDetailsUrl = new RegExp(`/organisation-details/${activeOrganisationId}$`);

      await test.step('Open active organisation users tab', async () => {
        await organisationApprovalsPage.openActiveOrganisationsTab();
        await expect(organisationApprovalsPage.heading).toBeVisible();
        await expect(organisationApprovalsPage.tabPanel).toBeVisible();
        await expect(organisationApprovalsPage.activeOrganisationRowByText(activeOrganisationName)).toBeVisible();
        await organisationApprovalsPage.openFirstActiveOrganisation();
        await expect(page).toHaveURL(activeDetailsUrl);

        await organisationApprovalsPage.openUsersTab();
        await expect(organisationApprovalsPage.usersList).toBeVisible();
      });

      await test.step('Use back link to return to the selected organisation details', async () => {
        await organisationApprovalsPage.clickBackLink();
        await expect(page).toHaveURL(activeDetailsUrl);
        await expect(organisationApprovalsPage.detailsPanel).toBeVisible();
        await expect(organisationApprovalsPage.organisationNameSummaryValue).toHaveText(activeOrganisationName);
        await expect(organisationApprovalsPage.usersList).toBeHidden();
      });

      await test.step('Use back link to return to active list', async () => {
        await organisationApprovalsPage.clickBackLink();
        await expect(page).toHaveURL(activeListUrlPattern);
        await expect(organisationApprovalsPage.activeOrganisationRowByText(activeOrganisationName)).toBeVisible();
      });

      await test.step('Open pending list from active list', async () => {
        await organisationApprovalsPage.openPendingOrganisationsTab();
        await expect(page).toHaveURL(pendingListUrlPattern);
        await expect(organisationApprovalsPage.pendingOrganisationRowByName(pendingOrganisationName)).toBeVisible();
      });

      await test.step('Open pending organisation details', async () => {
        await organisationApprovalsPage.openFirstPendingOrganisation();
        await expect(page).toHaveURL(new RegExp(`/organisation-details/${pendingOrganisationId}`));
        await expect(organisationApprovalsPage.detailsPanel).toBeVisible();
      });
    });
  }
);
