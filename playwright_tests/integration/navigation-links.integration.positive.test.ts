import { test, expect } from '../page-objects/page.fixtures';
import { config } from '../config/config';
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
    test('Retrying role lookup returns to the New PBAs deep link', async ({ page }) => {
      await setupNavigationLinksIntegrationPage(page, { authenticate: false });
      await page.route('**/auth/isAuthenticated', (route) => route.fulfill({ json: true }));
      await page.route('**/api/user/details', (route) => route.fulfill({ json: { roles: ['prd-admin'] } }));
      await page.route('**/api/user/details', (route) => route.fulfill({ status: 503 }), { times: 1 });

      const deepLink = new URL('/organisation/pbas?source=bookmark#main-content', config.baseUrl).toString();
      await page.goto(deepLink);
      await page.getByRole('button', { name: 'Try again' }).click();

      await expect(page).toHaveURL(deepLink);
      await expect(page.getByRole('heading', { name: /New PBAs/ })).toBeVisible();
    });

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
