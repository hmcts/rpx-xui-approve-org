import { test, expect } from '../page-objects/page.fixtures';
import { accessibilityCheck, activateByKeyboard, reachByKeyboardTab } from '../helpers/accessibility';
import { recordAccessibilityCheck } from '../helpers/accessibilityCheckEvidence';
import { openAccessibilityMockApp, setupAccessibilityMockSession } from './helpers/accessibility-mock-session';
import { clearOrganisationSearchSession } from '../integration/helpers/organisation-search.helpers';
import {
  setupPbaStatusUpdateApiMock,
  setupUpdatePbaApiMock,
  setupPendingOrganisationDecisionApiMock,
  setupStandardOrganisationApprovalsApiMocks,
  waitForPendingOrganisationDecisionResponse,
  waitForPendingPbaStatusResponse,
  waitForSetPbaStatusResponse,
  waitForOrganisationStatusResponse
} from '../integration/mocks';
import {
  ACCESSIBILITY_APPROVALS_MOCK_STATE,
  ACCESSIBILITY_PENDING_ORGANISATION_ID,
  ACCESSIBILITY_VISIBLE_PAGE_ROWS
} from './test-data/accessibility-approvals.mock-data';

test.describe(
  'Accessibility: organisation tab states and user upload',
  { tag: ['@accessibility', '@wave-a11y', '@lighthouse-a11y'] },
  () => {
    test.beforeEach(async ({ page }) => {
      await clearOrganisationSearchSession(page);
      await setupAccessibilityMockSession(page);
      await setupStandardOrganisationApprovalsApiMocks(page, ACCESSIBILITY_APPROVALS_MOCK_STATE);
      await setupPendingOrganisationDecisionApiMock(page, {
        organisationId: ACCESSIBILITY_PENDING_ORGANISATION_ID
      });
      await setupPbaStatusUpdateApiMock(page);
      await openAccessibilityMockApp(page);
    });

    test.afterEach(async () => {
      const testInfo = test.info();
      const completed = testInfo.annotations.some((annotation) => annotation.type === 'accessibility-state-audit');
      if (!completed && testInfo.status !== 'skipped') {
        await testInfo.attach('accessibility-execution.json', {
          body: JSON.stringify({ screen: testInfo.title, outcome: 'blocked', reason: 'Shared audit did not complete' }),
          contentType: 'application/json'
        });
      }
      expect(
        completed,
        `Accessibility journey "${testInfo.title}" must complete the shared audit`
      ).toBe(true);
    });

    test.describe('Pending organisations', () => {
      test(
        'pending organisations - pending organisations tab',
        { tag: ['@tabs-states'] },
        async ({ organisationApprovalsPage, page }, testInfo) => {
          await expect(organisationApprovalsPage.heading).toBeVisible();
          await expect(organisationApprovalsPage.pendingOverviewPanel).toBeVisible();
          await expect(organisationApprovalsPage.pendingOrganisationDataRows).toHaveCount(ACCESSIBILITY_VISIBLE_PAGE_ROWS);
          await expect(organisationApprovalsPage.pendingOrganisationDataRows.first().locator('.organisation-status-tag')).toHaveText('PENDING');
          await expect(organisationApprovalsPage.pendingOrganisationDataRows.nth(4).locator('.organisation-status-tag')).toHaveText('UNDER REVIEW');
          await expect(organisationApprovalsPage.pagination).toBeVisible();
          await accessibilityCheck(page, 'Pending organisations tab', testInfo);
        }
      );

      test(
        'pending organisations - pending registration details view',
        { tag: ['@tabs-states'] },
        async ({ organisationApprovalsPage, page }, testInfo) => {
          await organisationApprovalsPage.openPendingOrganisationsTab();
          await organisationApprovalsPage.waitForSpinnerToHide(60_000);
          await expect(organisationApprovalsPage.pendingOverviewPanel).toBeVisible();

          await organisationApprovalsPage.openFirstPendingOrganisation();
          await expect(page).toHaveURL(/\/organisation-details\/[^/?#]+(?:\/?|\?.*)$/);
          await expect(organisationApprovalsPage.detailsPanel).toBeVisible();
          await accessibilityCheck(page, 'Pending registration details view', testInfo);
        }
      );

      test(
        'pending organisations - pending registration approval confirmation',
        { tag: ['@tabs-states'] },
        async ({ organisationApprovalsPage, page }, testInfo) => {
          await organisationApprovalsPage.openPendingOrganisationsTab();
          await organisationApprovalsPage.waitForSpinnerToHide(60_000);
          await expect(organisationApprovalsPage.pendingOverviewPanel).toBeVisible();

          await organisationApprovalsPage.openFirstPendingOrganisation();
          await expect(organisationApprovalsPage.detailsPanel).toBeVisible();
          await expect(organisationApprovalsPage.approveOrganisationHeading).toBeVisible();

          await activateByKeyboard(page, organisationApprovalsPage.submitButton);
          const errorSummary = page.locator('.govuk-error-summary').first();
          await expect(errorSummary).toContainText('Select what would you like to do with this registration');

          const approveOption = organisationApprovalsPage.decisionOptionsGroup.getByRole('radio', { name: 'Approve it' });
          await activateByKeyboard(page, approveOption, 'Space');
          await expect(approveOption).toBeChecked();
          await activateByKeyboard(page, organisationApprovalsPage.submitButton);

          await expect(organisationApprovalsPage.confirmDecisionHeading).toHaveText(/Confirm your decision/i);
          await expect(organisationApprovalsPage.confirmButton).toBeVisible();
          await accessibilityCheck(page, 'Pending registration approval confirmation', testInfo);
          const decisionResponse = waitForPendingOrganisationDecisionResponse(page, ACCESSIBILITY_PENDING_ORGANISATION_ID);
          await activateByKeyboard(page, organisationApprovalsPage.confirmButton);
          await decisionResponse;
          await expect(page).toHaveURL(/\/organisation\/pending/);
          await expect(organisationApprovalsPage.successBanner(/Registration approved/i)).toBeVisible();
        }
      );
    });

    test.describe('New PBAs', () => {
      test('new PBAs - new PBAs tab', { tag: ['@tabs-states'] }, async ({ organisationApprovalsPage, page }, testInfo) => {
        await activateByKeyboard(page, organisationApprovalsPage.newPbasTab);
        await organisationApprovalsPage.waitForSpinnerToHide(60_000);
        await expect(organisationApprovalsPage.pendingPbasPanel).toBeVisible();
        await expect(organisationApprovalsPage.pendingPbaRows).toHaveCount(ACCESSIBILITY_VISIBLE_PAGE_ROWS);
        await expect(organisationApprovalsPage.pagination).toBeVisible();
        await accessibilityCheck(page, 'New PBAs tab', testInfo);
      });

      test(
        'new PBAs - pending PBA details view',
        { tag: ['@tabs-states'] },
        async ({ organisationApprovalsPage, page }, testInfo) => {
          await organisationApprovalsPage.openNewPbasTab();
          await organisationApprovalsPage.waitForSpinnerToHide(60_000);
          await expect(organisationApprovalsPage.pendingPbasPanel).toBeVisible();

          await organisationApprovalsPage.openFirstPendingPba();
          await expect(page).toHaveURL(/\/(?:organisation\/)?pbas\/new\/[^/?#]+(?:\/?|\?.*)$/);
          await expect(organisationApprovalsPage.newPbaDetailsPageHeading).toBeVisible();
          await expect(organisationApprovalsPage.newPbaAccountsHeading).toBeVisible();
          await accessibilityCheck(page, 'Pending PBA details view', testInfo);
        }
      );

      for (const state of ['approval confirmation', 'return from confirmation', 'approval completion'] as const) {
        test(
          `new PBAs - pending PBA ${state}`,
          { tag: ['@tabs-states'] },
          async ({ organisationApprovalsPage, page }, testInfo) => {
            await organisationApprovalsPage.openNewPbasTab();
            await organisationApprovalsPage.waitForSpinnerToHide(60_000);
            await expect(organisationApprovalsPage.pendingPbasPanel).toBeVisible();

            await organisationApprovalsPage.openFirstPendingPba();
            await expect(organisationApprovalsPage.newPbaDetailsPageHeading).toBeVisible();
            const decisionUrl = page.url();
            const decisionTitle = await page.title();
            if (state === 'return from confirmation') {
              await recordAccessibilityCheck(testInfo, 'Pending PBA decision', 'ATCE-16', 'title starts with H1', () =>
                expect.soft(page, 'ATCE-16: the pending PBA title starts with its H1').toHaveTitle(/^Approve new PBA number(?:\s|$)/, { timeout: 3000 })
              );
            }

            await organisationApprovalsPage.approveAllPendingPbas();
            await expect(organisationApprovalsPage.pendingPbaContinueButton).toBeEnabled();
            await activateByKeyboard(page, organisationApprovalsPage.pendingPbaContinueButton);

            await expect(organisationApprovalsPage.confirmDecisionHeading).toHaveText(/Confirm your decision/i);
            await expect(organisationApprovalsPage.confirmButton).toBeVisible();
            if (state === 'approval confirmation') {
              await accessibilityCheck(page, 'Pending PBA approval confirmation', testInfo);
              return;
            }
            if (state === 'return from confirmation') {
              await recordAccessibilityCheck(testInfo, 'Pending PBA confirmation', 'ATCE-16', 'title starts with H1', () =>
                expect.soft(page, 'ATCE-16: the PBA confirmation title starts with its H1').toHaveTitle(/^Confirm your decision(?:\s|$)/, { timeout: 3000 })
              );
              const confirmationTitle = await page.title();
              await recordAccessibilityCheck(testInfo, 'Pending PBA confirmation', 'ATCE-16', 'distinct from decision', () => {
                expect.soft(confirmationTitle, 'ATCE-16: decision and confirmation titles are distinct').not.toBe(decisionTitle);
              });
              const back = page.getByRole('link', { name: 'Back', exact: true })
                .or(page.getByRole('button', { name: 'Back', exact: true })).first();
              await expect.soft(back, 'The Back control exposes a link or button role').toBeVisible({ timeout: 3000 });
              await organisationApprovalsPage.clickBackLink();
              await expect(page).toHaveURL(decisionUrl);
              await expect(organisationApprovalsPage.newPbaDetailsPageHeading).toBeVisible();
              await expect(organisationApprovalsPage.pendingPbaDecisionRows.first().locator('input[value="accepted"]')).toBeChecked();
              await recordAccessibilityCheck(testInfo, 'Pending PBA return', 'ATCE-16', 'title restored', () =>
                expect.soft(page, 'ATCE-16: returning restores the PBA decision title').toHaveTitle(decisionTitle, { timeout: 3000 })
              );
              await accessibilityCheck(page, 'Pending PBA return from confirmation', testInfo);
              return;
            }

            const pbaStatusResponse = waitForSetPbaStatusResponse(page);
            const refreshedPbaList = waitForPendingPbaStatusResponse(page);
            await activateByKeyboard(page, organisationApprovalsPage.confirmButton);
            await pbaStatusResponse;
            await refreshedPbaList;
            await expect(organisationApprovalsPage.successBanner('PBA numbers updated')).toBeVisible();
            await accessibilityCheck(page, 'Pending PBA approval completion', testInfo);
          }
        );
      }
    });

    test.describe('Active organisations', () => {
      test(
        'active organisations - active organisations tab',
        { tag: ['@tabs-states'] },
        async ({ organisationApprovalsPage, page }, testInfo) => {
          await organisationApprovalsPage.openActiveOrganisationsTab();
          await organisationApprovalsPage.waitForSpinnerToHide(60_000);
          await expect(organisationApprovalsPage.activeOrganisationsPanel).toBeVisible();
          await expect(organisationApprovalsPage.activeOrganisationDataRows).toHaveCount(ACCESSIBILITY_VISIBLE_PAGE_ROWS);
          await expect(organisationApprovalsPage.activeOrganisationDataRows.first().locator('.organisation-status-tag')).toHaveText('ACTIVE');
          await expect(organisationApprovalsPage.pagination).toBeVisible();
          await accessibilityCheck(page, 'Active organisations tab', testInfo);
        }
      );

      test(
        'active organisations - active organisation details view',
        { tag: ['@tabs-states'] },
        async ({ organisationApprovalsPage, page }, testInfo) => {
          await organisationApprovalsPage.openActiveOrganisationsTab();
          await organisationApprovalsPage.waitForSpinnerToHide(60_000);
          await expect(organisationApprovalsPage.activeOrganisationViewLink()).toBeVisible();
          await organisationApprovalsPage.openFirstActiveOrganisation();
          await expect(organisationApprovalsPage.detailsPanel).toBeVisible();
          await expect(organisationApprovalsPage.detailsSectionHeading).toBeVisible();
          await accessibilityCheck(page, 'Active organisation details view', testInfo);
        }
      );

      test(
        'active organisations - user upload surface',
        { tag: ['@staff-details'] },
        async ({ organisationApprovalsPage, page }, testInfo) => {
          await organisationApprovalsPage.openActiveOrganisationsTab();
          await organisationApprovalsPage.waitForSpinnerToHide(60_000);
          await expect(organisationApprovalsPage.activeOrganisationViewLink()).toBeVisible();
          await organisationApprovalsPage.openFirstActiveOrganisation();
          await expect(organisationApprovalsPage.detailsPanel).toBeVisible();

          await organisationApprovalsPage.openUsersTab();
          await expect(organisationApprovalsPage.usersList).toBeVisible();

          await accessibilityCheck(page, 'User upload surface', testInfo);
        }
      );
    });

    test.describe('Additional interaction states', () => {
      for (const validation of [false, true]) {
        test(
          `active organisations - Change PBA ${validation ? 'validation' : 'form'}`,
          { tag: ['@interaction-states'] },
          async ({ organisationApprovalsPage, page, updatePbaPage }, testInfo) => {
            let approvalsTitle: string | undefined;
            if (!validation) {
              await expect(organisationApprovalsPage.heading).toHaveText('Organisation approvals');
              await recordAccessibilityCheck(testInfo, 'Organisation approvals', 'ATCE-16', 'title starts with H1', () =>
                expect.soft(page, 'ATCE-16: the approvals title starts with its H1').toHaveTitle(/^Organisation approvals(?:\s|$)/, { timeout: 3000 })
              );
              approvalsTitle = await page.title();
            }
            const [organisation] = ACCESSIBILITY_APPROVALS_MOCK_STATE.organisations.activeOrganisations;
            const [pba] = organisation.paymentAccount;
            const update = await setupUpdatePbaApiMock(page);
            await openAccessibilityMockApp(page, `/change/pba/${organisation.organisationIdentifier}/${pba}`);
            await expect(updatePbaPage.heading).toHaveText('Organisation payment by account (PBA) number');
            await expect(updatePbaPage.pbaInput).toHaveValue(pba);
            if (validation) {
              await updatePbaPage.pbaInput.fill('PBA123');
              await activateByKeyboard(page, updatePbaPage.submitButton);
              await expect(updatePbaPage.validationSummary).toBeVisible();
              await expect(updatePbaPage.pbaInputError).toBeVisible();
              expect(update.getLastPayload()).toBeUndefined();
            }
            const expectedTitle = validation
              ? /^Error:\s*Organisation payment by account \(PBA\) number(?:\s|$)/
              : /^Organisation payment by account \(PBA\) number(?:\s|$)/;
            await recordAccessibilityCheck(testInfo, `${validation ? 'Invalid Change PBA' : 'Change PBA'}`, 'ATCE-16', 'title identifies state', () =>
              expect.soft(page, 'ATCE-16: Change PBA title identifies the form and its validation state').toHaveTitle(expectedTitle, { timeout: 3000 })
            );
            if (approvalsTitle !== undefined) {
              await recordAccessibilityCheck(testInfo, 'Change PBA', 'ATCE-16', 'distinct from approvals', async () => {
                expect.soft(await page.title(), 'ATCE-16: approvals and Change PBA routes have distinct titles').not.toBe(approvalsTitle);
              });
            }
            await accessibilityCheck(page, `Change PBA ${validation ? 'validation' : 'form'}`, testInfo);
          }
        );
      }
      test(
        'pending organisations - search results state',
        { tag: ['@interaction-states'] },
        async ({ organisationApprovalsPage, page }, testInfo) => {
          await expect(organisationApprovalsPage.pendingOverviewPanel).toBeVisible();
          await organisationApprovalsPage.waitForSpinnerToHide(60_000);

          await organisationApprovalsPage.searchInput.fill('Northgate');
          const pendingOrganisationsResponse = waitForOrganisationStatusResponse(page, 'PENDING,REVIEW');
          await activateByKeyboard(page, organisationApprovalsPage.searchButton);
          await pendingOrganisationsResponse;
          await expect(organisationApprovalsPage.pendingOrganisationDataRows.first()).toBeVisible();

          await accessibilityCheck(page, 'Pending organisations search results', testInfo);
        }
      );

      test(
        'active organisations - pagination page 2',
        { tag: ['@interaction-states'] },
        async ({ organisationApprovalsPage, page }, testInfo) => {
          await organisationApprovalsPage.openActiveOrganisationsTab();
          await organisationApprovalsPage.waitForSpinnerToHide(60_000);
          await expect(organisationApprovalsPage.activeOrganisationsPanel).toBeVisible();

          const pagination = organisationApprovalsPage.pagination;
          const pageTwo = pagination.getByRole('link', { name: /^page 2$/i })
            .or(pagination.locator('a').filter({ hasText: /^page\s+2$/i }));
          await expect(pageTwo).toBeVisible();
          const reachedByTab = await reachByKeyboardTab(page, pageTwo);
          await recordAccessibilityCheck(testInfo, 'Active organisations pagination', 'ATCE-15', 'Tab reaches page 2', () => {
            expect.soft(reachedByTab, 'The page-two control should be reachable by Tab').toBe(true);
          });
          const [response] = await Promise.all([
            waitForOrganisationStatusResponse(page, 'ACTIVE'),
            reachedByTab ? page.keyboard.press('Enter') : pageTwo.click()
          ]);
          expect(response.request().postDataJSON()).toMatchObject({
            searchRequest: { pagination_parameters: { page_number: 2 } }
          });
          await expect(organisationApprovalsPage.activeOrganisationsPanel).toBeVisible();
          await expect(organisationApprovalsPage.activeOrganisationDataRows).toHaveCount(ACCESSIBILITY_VISIBLE_PAGE_ROWS);

          await accessibilityCheck(page, 'Active organisations pagination page 2', testInfo);
        }
      );

      test(
        'pending organisations - pending registration decision validation error',
        { tag: ['@interaction-states'] },
        async ({ organisationApprovalsPage, page }, testInfo) => {
          await organisationApprovalsPage.openFirstPendingOrganisation();
          await expect(organisationApprovalsPage.detailsPanel).toBeVisible();

          await activateByKeyboard(page, organisationApprovalsPage.submitButton);
          const errorSummary = page.locator('.govuk-error-summary').first();
          await expect(errorSummary).toBeVisible();
          await expect(errorSummary).toHaveAttribute('role', 'alert');
          await expect(errorSummary).toContainText('Select what would you like to do with this registration');
          await expect(errorSummary.getByRole('link')).toHaveAttribute('href', '#reason-0');
          await expect(page.locator('#reason-0')).toHaveAttribute('aria-describedby', 'error-message');
          await expect(page.locator('#error-message')).toBeVisible();

          const errorLink = errorSummary.getByRole('link');
          await expect.soft(errorSummary, 'ATCE-3: invalid submission focuses the error summary').toBeFocused({ timeout: 3_000 });
          if (await errorSummary.evaluate((element) => element === document.activeElement)) {
            await page.keyboard.press('Tab');
            await expect.soft(errorLink, 'ATCE-3: Tab reaches the summary link').toBeFocused({ timeout: 3_000 });
            if (await errorLink.evaluate((element) => element === document.activeElement)) {
              await page.keyboard.press('Enter');
              await expect.soft(page.locator('#reason-0'), 'ATCE-3: Enter focuses the invalid radio').toBeFocused({ timeout: 3_000 });
            }
          }

          await accessibilityCheck(page, 'Pending registration decision validation error', testInfo);
        }
      );

      test(
        'pending organisations - pending registration rejection confirmation',
        { tag: ['@interaction-states'] },
        async ({ organisationApprovalsPage, page }, testInfo) => {
          await organisationApprovalsPage.openFirstPendingOrganisation();
          await expect(organisationApprovalsPage.detailsPanel).toBeVisible();

          const rejectOption = organisationApprovalsPage.decisionOptionsGroup.getByRole('radio', { name: 'Reject it' });
          const firstOption = organisationApprovalsPage.decisionOptionsGroup.getByRole('radio', { name: 'Approve it' });
          await activateByKeyboard(page, firstOption, 'Space');
          await page.keyboard.press('ArrowDown');
          await expect(rejectOption).toBeChecked();
          await activateByKeyboard(page, organisationApprovalsPage.submitButton);

          await expect(organisationApprovalsPage.confirmDecisionHeading).toHaveText(/Confirm your decision/i);
          await expect(organisationApprovalsPage.confirmButton).toBeVisible();

          await accessibilityCheck(page, 'Pending registration rejection confirmation', testInfo);
          const decisionResponse = waitForPendingOrganisationDecisionResponse(page, ACCESSIBILITY_PENDING_ORGANISATION_ID);
          await activateByKeyboard(page, organisationApprovalsPage.confirmButton);
          await decisionResponse;
          await expect(page).toHaveURL(/\/organisation\/pending/);
          await expect(organisationApprovalsPage.successBanner(/Registration rejected/i)).toBeVisible();
        }
      );

      test(
        'pending organisations - pending registration review confirmation',
        { tag: ['@interaction-states'] },
        async ({ organisationApprovalsPage, page }, testInfo) => {
          await organisationApprovalsPage.openFirstPendingOrganisation();
          await expect(organisationApprovalsPage.detailsPanel).toBeVisible();

          const reviewOption = organisationApprovalsPage.decisionOptionsGroup.getByRole('radio', { name: /Place registration under review/i });
          const firstOption = organisationApprovalsPage.decisionOptionsGroup.getByRole('radio', { name: 'Approve it' });
          await activateByKeyboard(page, firstOption, 'Space');
          await page.keyboard.press('ArrowUp');
          await expect(reviewOption).toBeChecked();
          await activateByKeyboard(page, organisationApprovalsPage.submitButton);

          await expect(organisationApprovalsPage.confirmDecisionHeading).toHaveText(/Confirm your decision/i);
          await expect(organisationApprovalsPage.confirmButton).toBeVisible();

          await accessibilityCheck(page, 'Pending registration review confirmation', testInfo);
        }
      );

      test(
        'new PBAs - pending PBA decision validation error',
        { tag: ['@interaction-states'] },
        async ({ organisationApprovalsPage, page }, testInfo) => {
          await organisationApprovalsPage.openNewPbasTab();
          await organisationApprovalsPage.waitForSpinnerToHide(60_000);
          await expect(organisationApprovalsPage.pendingPbasPanel).toBeVisible();

          await organisationApprovalsPage.openFirstPendingPba();
          await expect(organisationApprovalsPage.newPbaDetailsPageHeading).toBeVisible();

          await activateByKeyboard(page, organisationApprovalsPage.pendingPbaContinueButton);
          const errorSummary = page.locator('.govuk-error-summary').first();
          await expect(errorSummary).toBeVisible();
          await expect(errorSummary).toHaveAttribute('role', 'alert');
          await expect(errorSummary).toContainText(/select the decision for the pba account/i);
          await expect(errorSummary.getByRole('link')).toHaveAttribute('href', '#heading');
          await expect(page.locator('#heading')).toBeVisible();

          await accessibilityCheck(page, 'Pending PBA decision validation error', testInfo);
        }
      );

      for (const state of ['confirmation', 'completion'] as const) {
        test(
          `active organisations - delete ${state}`,
          { tag: ['@interaction-states'] },
          async ({ organisationApprovalsPage, page }, testInfo) => {
            await organisationApprovalsPage.openActiveOrganisationsTab();
            await organisationApprovalsPage.waitForSpinnerToHide(60_000);
            await expect(organisationApprovalsPage.activeOrganisationViewLink()).toBeVisible();

            await organisationApprovalsPage.openFirstActiveOrganisation();
            await expect(organisationApprovalsPage.detailsPanel).toBeVisible();

            await page.route('**/api/organisations/**', async (route) => {
              if (route.request().method().toUpperCase() === 'DELETE') {
                await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
                return;
              }
              await route.fallback();
            });
            await activateByKeyboard(page, organisationApprovalsPage.deleteOrganisationDetailsButton);
            await expect(organisationApprovalsPage.confirmDecisionHeading).toBeVisible();
            await expect(organisationApprovalsPage.deleteWarningText).toBeVisible();

            if (state === 'confirmation') {
              await accessibilityCheck(page, 'Active organisation delete confirmation', testInfo);
              return;
            }

            const deleteResponse = page.waitForResponse((response) => {
              const request = response.request();
              return request.method().toUpperCase() === 'DELETE' && new URL(response.url()).pathname.startsWith('/api/organisations/');
            });
            await activateByKeyboard(page, organisationApprovalsPage.deleteOrganisationConfirmButton);
            await deleteResponse;
            await expect(organisationApprovalsPage.deletedOrganisationBannerTitle).toBeVisible();
            await accessibilityCheck(page, 'Active organisation delete completion', testInfo);
          }
        );
      }
    });
  }
);
