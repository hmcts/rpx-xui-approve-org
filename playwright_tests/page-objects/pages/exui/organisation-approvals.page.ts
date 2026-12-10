import { errors, expect, type Locator, type Page } from '@playwright/test';
import { ExuiSpinnerComponent } from '@hmcts/playwright-common';
import { BasePage } from '../../base';
import {
  activeSearchFailureMessage,
  activeSearchUnavailableTimeoutMessage,
  isActiveOrganisationSearchRequest
} from '../../../helpers/active-organisation-search';

const ACTIVE_ORGANISATIONS_ROUTE_PATTERN = /\/(?:organisation\/active|service-down|not-authorised)(?:\/?|\?.*)$/;
const ORGANISATION_DETAILS_ROUTE_PATTERN = /\/organisation-details\/[^/?#]+(?:\/?|\?.*)$/;
const TRANSIENT_SEARCH_ATTEMPTS = 3;
const TRANSIENT_SEARCH_RETRY_DELAY_MS = 1_000;
const TAB_READY_TIMEOUT_MS = 60_000;
const ACTIVE_SEARCH_RESPONSE_TIMEOUT_MS = 40_000;

export type OrganisationTableRow = {
  name: string;
  organisationIdentifier: string;
  address: string;
  administrator: string;
  administratorEmail: string;
  date: string;
  status: string;
};

export type PendingPbaTableRow = {
  organisationName: string;
  pbaNumbers: string[];
  administrator: string;
  administratorEmail: string;
  dateReceived: string;
};

export class OrganisationApprovalsPage extends BasePage {
  private static readonly invalidPbaMessage = 'PBA numbers must start with PBA/pba and be followed by 7 alphanumeric characters';
  private readonly exuiSpinner: ExuiSpinnerComponent;
  private selectedDecisionRadio?: Locator;

  constructor(page: Page) {
    super(page);
    this.exuiSpinner = new ExuiSpinnerComponent(page);
  }

  readonly heading = this.page.locator('main#main-content h1.hmcts-page-heading__title');
  readonly contentMain = this.page.locator('main#content');
  readonly tabPanel = this.page.locator('.govuk-tabs > .govuk-tabs__panel[role="tabpanel"]');
  readonly pendingOverviewPanel = this.page.locator('app-pending-overview-component');
  readonly pendingOrganisationRows = this.pendingOverviewPanel.locator('table.pending-organisations tr');
  readonly pendingOrganisationDataRows = this.pendingOverviewPanel.locator(
    'table.pending-organisations tr.govuk-table__row:has(td.govuk-table__cell)'
  );

  readonly searchInput = this.page.locator('#search');
  readonly searchButton = this.page.locator('.search-organisations-form form button.hmcts-search__button:not(.govuk-button--secondary)');
  readonly detailsPanel = this.page.locator('app-org-details-info:visible, app-org-details-info-old:visible').first();
  readonly organisationStatusBadge = this.page.locator('app-identity-bar-component .hmcts-badge');
  readonly serviceErrorHeading = this.page.getByRole('heading', { name: 'Sorry, there is a problem with the service' }).first();
  readonly approveOrganisationHeading = this.detailsPanel.locator('h1.govuk-heading-xl');
  readonly confirmDecisionHeading = this.contentMain.getByRole('heading', { level: 1, name: /Confirm your decision/i });
  readonly confirmDecisionErrorSummary = this.contentMain.locator('.govuk-error-summary').first();
  readonly confirmDecisionErrorSummaryTitle = this.confirmDecisionErrorSummary.locator('.govuk-error-summary__title').first();
  readonly confirmButton = this.contentMain.getByRole('button', { name: /Confirm/i }).first();
  readonly submitButton = this.detailsPanel.locator('button[type="submit"].govuk-button').first();
  readonly decisionOptionsGroup = this.detailsPanel.getByRole('group', {
    name: /What would you like to do with this registration/i
  });

  readonly noDecisionSelectedError = this.detailsPanel.locator('#error-message');
  readonly deleteOrganisationDetailsButton = this.detailsPanel.locator('button.govuk-button--secondary').first();
  readonly deleteOrganisationConfirmButton = this.contentMain.locator('button.govuk-button--warning').first();
  readonly goBackToActiveLink = this.contentMain.locator('a[href*="/active-organisation"]');
  readonly deleteWarningText = this.contentMain.locator('.govuk-warning-text__text');
  readonly whatHappensNextHeading = this.contentMain.locator('h2.govuk-heading-m');
  readonly tellOrganisationText = this.contentMain.locator('p.govuk-body').nth(0);
  readonly usersRemovedText = this.contentMain.locator('p.govuk-body').nth(1);
  readonly tabCollection = this.page.locator('.govuk-tabs');
  readonly pendingOrganisationsTab = this.tabCollection.locator('a.govuk-tabs__tab[href*="/organisation/pending"]');
  readonly newPbasTab = this.tabCollection.locator('a.govuk-tabs__tab[href*="/organisation/pbas"]');
  readonly pendingPbasPanel = this.page.locator('app-pending-pbas');
  readonly pendingPbasRows = this.pendingPbasPanel.locator('table.govuk-table tbody tr');
  readonly pendingPbaViewLinkLocator = this.pendingPbasPanel.locator('table.govuk-table a.govuk-link[href*="/new/"]').first();
  readonly pendingPbaDecisionRows = this.page.locator('app-pba-account-approval');
  readonly pendingPbaValidationSummary = this.page.locator('app-new-pbas-info').getByRole('alert');
  readonly pendingPbaSubmissionErrors = this.page.locator('app-new-pbas').getByRole('alert');
  readonly pendingPbaContinueButton = this.page.locator('app-new-pbas-info button[type="submit"].govuk-button').first();
  readonly newPbaDetailsPageHeading = this.page.locator('app-new-pbas-info h1.govuk-heading-xl').first();
  readonly newPbaAccountsHeading = this.page.locator('app-new-pbas-info h2.govuk-heading-m#heading').first();
  readonly activeOrganisationsTab = this.tabCollection.locator('a.govuk-tabs__tab[href*="/organisation/active"]');
  readonly activeOrganisationsPanel = this.page.locator('app-prd-org-overview-component');
  readonly staffDetailsHeaderTabLocator = this.page.locator('a[href*="/caseworker-details"]').first();
  readonly staffDetailsPageHeading = this.page.locator('app-prd-caseworker-details .govuk-heading-l');
  readonly activeOrganisationRows = this.activeOrganisationsPanel.locator('table.active-organisations tr');
  readonly activeOrganisationDataRows = this.activeOrganisationsPanel.locator(
    'table.active-organisations tr.govuk-table__row:has(td.govuk-table__cell)'
  );

  readonly subNavigation = this.page.locator('nav.hmcts-sub-navigation');
  readonly usersTabLink = this.subNavigation.locator('li.hmcts-sub-navigation__item').nth(1).locator('button.hmcts-sub-navigation__link');
  readonly usersList = this.page.locator('xuilib-user-list');
  readonly userUploadSurfaceLocator = this.page
    .locator('input[type="file"], xuilib-user-list, app-org-details-info, app-org-details-info-old')
    .first();

  readonly usersTableRows = this.usersList.locator('table tbody tr');
  readonly detailsSectionHeading = this.detailsPanel.getByRole('heading', {
    level: 2,
    name: /^(Administrator details|PBAs)$/
  }).last();

  readonly pendingOrganisationViewLinkLocator = this.pendingOverviewPanel
    .locator('table.pending-organisations a.govuk-link[href*="/organisation-details/"]')
    .first();

  readonly pendingPbaRows = this.pendingPbasPanel.locator('table.govuk-table tbody tr');

  readonly activeOrganisationViewLinkLocator = this.activeOrganisationsPanel
    .locator('table.active-organisations a.govuk-link[href*="/organisation-details/"]')
    .first();

  readonly notificationBannerMessage = this.page.locator('app-notification-banner-component .hmcts-banner__message');
  readonly deletedOrganisationBannerTitle = this.contentMain.locator('.govuk-panel--confirmation .govuk-panel__title');
  readonly pagination = this.page.locator('xuilib-hmcts-pagination');
  readonly pendingOrganisationEmptyState = this.page.getByText('There are no new registrations.');
  readonly pendingPbaEmptyState = this.page.getByText('There are no new PBA requests.');
  readonly organisationNameSummaryValue = this.detailsPanel
    .locator('.govuk-summary-list__row .govuk-summary-list__value')
    .first();

  readonly validationSummary = this.page.locator('#errorSummary');
  readonly loadingSpinnerOverlay = this.page.locator('xuilib-loading-spinner .spinner-container');

  private async serviceErrorMessage(): Promise<string | undefined> {
    if (!(await this.serviceErrorHeading.isVisible().catch(() => false))) {
      return undefined;
    }

    return (await this.serviceErrorHeading.innerText().catch(() => '')).trim() || 'Sorry, there is a problem with the service';
  }

  private normaliseCellText(value: string): string {
    return value.replace(/\s+/g, ' ').trim();
  }

  private splitCellLines(value: string): string[] {
    return value
      .split('\n')
      .map((line) => this.normaliseCellText(line))
      .filter(Boolean);
  }

  private async readTableCells(rows: Locator, expectedRowCount?: number): Promise<string[][]> {
    if (expectedRowCount !== undefined) {
      await expect(rows).toHaveCount(expectedRowCount);
    }

    const rowCount = await rows.count();
    const tableRows: string[][] = [];

    for (let rowIndex = 0; rowIndex < rowCount; rowIndex += 1) {
      tableRows.push(await rows.nth(rowIndex).locator('td.govuk-table__cell').allInnerTexts());
    }

    return tableRows;
  }

  private mapOrganisationTableRow(cells: string[]): OrganisationTableRow {
    const [organisationCell, addressCell, administratorCell, dateCell, statusCell] = cells;
    const [name = '', organisationIdentifier = ''] = this.splitCellLines(organisationCell);
    const [administrator = '', administratorEmail = ''] = this.splitCellLines(administratorCell);

    return {
      name,
      organisationIdentifier,
      address: this.normaliseCellText(addressCell),
      administrator,
      administratorEmail,
      date: this.normaliseCellText(dateCell),
      status: this.normaliseCellText(statusCell)
    };
  }

  async pendingOrganisationTableRows(expectedRowCount?: number): Promise<OrganisationTableRow[]> {
    const rows = await this.readTableCells(this.pendingOrganisationDataRows, expectedRowCount);

    return rows.map((cells) => this.mapOrganisationTableRow(cells));
  }

  async activeOrganisationTableRows(expectedRowCount?: number): Promise<OrganisationTableRow[]> {
    const rows = await this.readTableCells(this.activeOrganisationDataRows, expectedRowCount);

    return rows.map((cells) => this.mapOrganisationTableRow(cells));
  }

  async pendingPbaTableRows(): Promise<PendingPbaTableRow[]> {
    const rows = await this.readTableCells(this.pendingPbaRows);

    return rows.map((cells) => {
      const [organisationName = '', pbaNumbersCell = '', administratorCell = '', dateReceivedCell = ''] = cells;
      const [administrator = '', administratorEmail = ''] = this.splitCellLines(administratorCell);

      return {
        organisationName: this.normaliseCellText(organisationName),
        pbaNumbers: this.splitCellLines(pbaNumbersCell),
        administrator,
        administratorEmail,
        dateReceived: this.normaliseCellText(dateReceivedCell)
      };
    });
  }

  pendingOrganisationViewLink(): Locator {
    return this.pendingOrganisationViewLinkLocator;
  }

  pendingPbaViewLink(): Locator {
    return this.pendingPbaViewLinkLocator;
  }

  staffDetailsHeaderTab(): Locator {
    return this.staffDetailsHeaderTabLocator;
  }

  pendingOrganisationRowsByName(organisationName: string): Locator {
    return this.pendingOrganisationRows.filter({ hasText: organisationName });
  }

  pendingOrganisationRowByName(organisationName: string): Locator {
    return this.pendingOrganisationRowsByName(organisationName).first();
  }

  pendingOrganisationRowById(organisationId: string): Locator {
    return this.pendingOrganisationRows.filter({ has: this.organisationDetailsLinkById(organisationId) }).first();
  }

  pendingOrganisationViewLinkById(organisationId: string): Locator {
    return this.pendingOrganisationRowById(organisationId)
      .locator('a.govuk-link[href*="/organisation-details/"]')
      .first();
  }

  activeOrganisationRowsByText(searchText: string): Locator {
    return this.activeOrganisationRows.filter({ hasText: searchText });
  }

  activeOrganisationRowByText(searchText: string): Locator {
    return this.activeOrganisationRowsByText(searchText).first();
  }

  activeOrganisationRowById(organisationId: string): Locator {
    return this.activeOrganisationRows.filter({ has: this.organisationDetailsLinkById(organisationId) }).first();
  }

  private organisationDetailsLinkById(organisationId: string): Locator {
    const path = `/organisation-details/${encodeURIComponent(organisationId)}`;
    return this.page.locator(`a.govuk-link[href="${path}"], a.govuk-link[href="${path}/"], a.govuk-link[href^="${path}?"]`);
  }

  activeOrganisationCellByIndex(organisationId: string, cellIndex: number): Locator {
    return this.activeOrganisationRowById(organisationId).locator('td.govuk-table__cell').nth(cellIndex);
  }

  activeOrganisationNameCell(organisationId: string): Locator {
    return this.activeOrganisationCellByIndex(organisationId, 0);
  }

  activeOrganisationAddressCell(organisationId: string): Locator {
    return this.activeOrganisationCellByIndex(organisationId, 1);
  }

  activeOrganisationAdministratorCell(organisationId: string): Locator {
    return this.activeOrganisationCellByIndex(organisationId, 2);
  }

  activeOrganisationDateApprovedCell(organisationId: string): Locator {
    return this.activeOrganisationCellByIndex(organisationId, 3);
  }

  activeOrganisationStatusCell(organisationId: string): Locator {
    return this.activeOrganisationCellByIndex(organisationId, 4);
  }

  activeOrganisationViewLink(): Locator {
    return this.activeOrganisationViewLinkLocator;
  }

  pendingPbaRowsByText(searchText: string): Locator {
    return this.pendingPbaRows.filter({ hasText: searchText });
  }

  pendingPbaRowByText(searchText: string): Locator {
    return this.pendingPbaRowsByText(searchText).first();
  }

  successBanner(messageText: RegExp | string): Locator {
    return this.notificationBannerMessage.filter({ hasText: messageText }).first();
  }

  deletedOrganisationBanner(organisationName: string): Locator {
    return this.deletedOrganisationBannerTitle.filter({ hasText: organisationName }).first();
  }

  organisationDetailsPbaRow(pbaNumber: string): Locator {
    return this.detailsPanel
      .locator('.govuk-summary-list__row')
      .filter({ hasText: 'PBA number' })
      .filter({ hasText: pbaNumber })
      .first();
  }

  async searchForOrganisation(organisationName: string): Promise<void> {
    await this.prepareOrganisationSearch(organisationName);
    await this.searchButton.click();
  }

  private async prepareOrganisationSearch(organisationName: string): Promise<void> {
    await this.waitForSpinnerToHide(60_000);
    const serviceErrorMessage = await this.serviceErrorMessage();
    if (serviceErrorMessage) {
      throw new Error(`Organisation results are unavailable: ${serviceErrorMessage}`);
    }
    await this.searchInput.fill(organisationName);
    await expect(this.searchInput).toHaveValue(organisationName);
  }

  private async waitForOrganisationRecoveryState(timeoutMs = 60_000): Promise<'pending' | 'service-error'> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (await this.serviceErrorHeading.isVisible().catch(() => false)) {
        return 'service-error';
      }
      if (await this.pendingOverviewPanel.isVisible().catch(() => false)) {
        return 'pending';
      }
      await this.page.waitForTimeout(250);
    }
    throw new Error(`Organisation recovery did not reach a pending or service-error state within ${timeoutMs}ms.`);
  }

  async searchForOrganisationWithTransientRecovery(organisationName: string): Promise<void> {
    const searchPageUrl = this.page.url();

    for (let attempt = 1; attempt <= TRANSIENT_SEARCH_ATTEMPTS; attempt += 1) {
      try {
        await this.searchForOrganisation(organisationName);
        await this.waitForSpinnerToHide(60_000);
      } catch (error) {
        if (!(await this.serviceErrorHeading.isVisible().catch(() => false))) {
          throw error;
        }
      }

      const recoveryState = await this.waitForOrganisationRecoveryState();
      if (recoveryState === 'pending') {
        return;
      }

      if (attempt === TRANSIENT_SEARCH_ATTEMPTS) {
        throw new Error(`Organisation search remained unavailable after ${TRANSIENT_SEARCH_ATTEMPTS} attempts.`);
      }

      await this.page.goto(searchPageUrl, { waitUntil: 'domcontentloaded' });
      const postReloadState = await this.waitForOrganisationRecoveryState();
      if (postReloadState === 'service-error' && attempt === TRANSIENT_SEARCH_ATTEMPTS - 1) {
        throw new Error(`Organisation search remained unavailable after ${TRANSIENT_SEARCH_ATTEMPTS} attempts.`);
      }
      await new Promise((resolve) => setTimeout(resolve, TRANSIENT_SEARCH_RETRY_DELAY_MS * attempt));
    }
  }

  async waitForActiveOrganisationResults(timeout = 60_000): Promise<void> {
    await expect.poll(async () => {
      const serviceErrorMessage = await this.serviceErrorMessage();
      if (serviceErrorMessage) {
        throw new Error(`Organisation results are unavailable: ${serviceErrorMessage}`);
      }

      await this.waitForSpinnerToHide(timeout);
      return this.activeOrganisationsPanel.locator('table.active-organisations').isVisible();
    }, {
      message: 'Active organisation results did not become available',
      timeout,
      intervals: [1_000, 2_000, 5_000]
    }).toBe(true);
  }

  /**
   * Searches active organisations and proves the backing POST /api/organisations?status=ACTIVE call succeeded.
   * The response budget starts immediately before the Search click, after initial UI readiness.
   * Failure messages report the observed status or timeout without assuming the cause.
   */
  async searchActiveOrganisations(searchTerm: string, timeoutMs = ACTIVE_SEARCH_RESPONSE_TIMEOUT_MS): Promise<void> {
    await this.prepareOrganisationSearch(searchTerm);

    const searchResponse = this.page
      .waitForResponse(
        (response) => {
          const request = response.request();
          return isActiveOrganisationSearchRequest(
            { method: request.method(), url: response.url(), postData: () => request.postDataJSON() },
            searchTerm
          );
        },
        { timeout: timeoutMs }
      )
      .then(
        (response) => ({ response }),
        (error: unknown) => ({ error })
      );

    await this.searchButton.click();
    const outcome = await searchResponse;
    if ('error' in outcome) {
      if (outcome.error instanceof errors.TimeoutError) {
        throw new Error(activeSearchUnavailableTimeoutMessage(timeoutMs));
      }
      throw outcome.error;
    }

    const status = outcome.response.status();
    if (status >= 500) {
      const body: unknown = await outcome.response.json().catch(() => undefined);
      const failureMessage = activeSearchFailureMessage({ status, body });
      if (failureMessage) {
        throw new Error(failureMessage);
      }
    }
    expect(status, 'Active organisation search must return HTTP 200').toBe(200);
  }

  async searchForPendingOrganisation(organisationName: string, organisationId: string): Promise<void> {
    await expect.poll(async () => {
      await this.searchForOrganisation(organisationName);
      await this.waitForSpinnerToHide(60_000);

      return this.pendingOrganisationRowById(organisationId).count();
    }, {
      message: `Pending organisation ${organisationId} was not returned by search`,
      timeout: 60_000,
      intervals: [1_000, 2_000, 5_000]
    }).toBeGreaterThan(0);
  }

  async searchForActiveOrganisation(organisationName: string, organisationId: string, timeout = 60_000): Promise<void> {
    await this.searchForOrganisation(organisationName);
    await this.waitForSpinnerToHide(timeout);
  }

  async openPaginationPage(pageNumber: number): Promise<void> {
    await this.pagination.waitFor({ state: 'visible' });

    const pageNumberText = String(pageNumber);
    const linkCandidate = this.pagination.getByRole('link', { name: pageNumberText }).first();
    if (await linkCandidate.count()) {
      await linkCandidate.click();
      return;
    }

    const buttonCandidate = this.pagination.getByRole('button', { name: pageNumberText }).first();
    if (await buttonCandidate.count()) {
      await buttonCandidate.click();
      return;
    }

    await this.pagination.locator('a, button').filter({ hasText: pageNumberText }).first().click();
  }

  async openFirstPendingOrganisation(): Promise<void> {
    await this.openOrganisationDetails(this.pendingOrganisationViewLink());
  }

  async openPendingOrganisationById(organisationId: string): Promise<void> {
    await this.openOrganisationDetails(this.pendingOrganisationViewLinkById(organisationId));
  }

  async clickBackLink(): Promise<void> {
    const roleBackLink = this.page.getByRole('link', { name: /^Back$/ }).first();
    if (await roleBackLink.count()) {
      await roleBackLink.click();
      return;
    }

    await this.page.locator('a', { hasText: /^Back$/ }).first().click();
  }

  async openFirstActiveOrganisation(): Promise<void> {
    await this.openOrganisationDetails(this.activeOrganisationViewLink());
  }

  async openActiveOrganisationById(organisationId: string): Promise<void> {
    await this.openOrganisationDetails(this.activeOrganisationRowById(organisationId).locator('a.govuk-link').first());
  }

  pendingPbaDecisionRow(pbaNumber: string): Locator {
    return this.pendingPbaDecisionRows.filter({ hasText: pbaNumber });
  }

  pendingPbaConfirmationRow(pbaNumber: string): Locator {
    return this.page.locator('app-pba-account-decision').filter({ has: this.page.getByText(pbaNumber, { exact: true }) });
  }

  async choosePendingPbaDecision(pbaNumber: string, decision: 'accepted' | 'rejected'): Promise<void> {
    await this.pendingPbaDecisionRow(pbaNumber).locator(`input[value="${decision}"]`).check();
  }

  async changePendingPba(pbaNumber: string): Promise<void> {
    await this.pendingPbaDecisionRow(pbaNumber).getByRole('link', { name: 'Change', exact: true }).click();
  }

  async openFirstPendingPba(): Promise<void> {
    await this.pendingPbaViewLink().click();
  }

  async approveFirstInvalidPbaAndExpectValidationError(): Promise<void> {
    await this.openNewPbasTab();
    await this.pendingPbaViewLink().waitFor({ state: 'visible', timeout: 30_000 });
    await this.openFirstPendingPba();
    await this.approveAllPendingPbas();
    await this.continuePendingPbaDecision();
    await this.confirmDecisionHeading.waitFor({ state: 'visible' });
    await this.confirmButton.click();
  }

  async approveAllPendingPbas(): Promise<void> {
    await this.pendingPbaDecisionRows.first().waitFor({ state: 'visible', timeout: 60_000 });
    const pendingPbaCount = await this.pendingPbaDecisionRows.count();

    for (let index = 0; index < pendingPbaCount; index += 1) {
      await this.pendingPbaDecisionRows
        .nth(index)
        .locator('input.govuk-radios__input')
        .first()
        .check({ force: true });
    }
  }

  async continuePendingPbaDecision(): Promise<void> {
    await this.pendingPbaContinueButton.click();
  }

  async openStaffDetailsTab(): Promise<void> {
    await this.waitForTabToBeClickable('Staff details');
    await this.staffDetailsHeaderTab().click();
  }

  private async openOrganisationDetails(viewLink: Locator): Promise<void> {
    await Promise.all([
      this.page.waitForURL(ORGANISATION_DETAILS_ROUTE_PATTERN),
      viewLink.click()
    ]);
    await this.waitForSpinnerToHide(60_000);
    await expect(this.detailsPanel).toBeVisible();
  }

  private async selectDecisionRadio(decisionRadio: Locator, decisionName: string): Promise<void> {
    await expect(this.decisionOptionsGroup).toBeVisible();
    await expect(decisionRadio, `Unable to select decision radio: ${decisionName}`).toBeVisible();
    await decisionRadio.click();
    await expect(decisionRadio, `Unable to select decision radio: ${decisionName}`).toBeChecked();
  }

  async chooseDecision(decisionLabel: string | RegExp): Promise<Locator> {
    const decisionRadio = this.decisionOptionsGroup.getByRole('radio', { name: decisionLabel }).first();
    await this.selectDecisionRadio(decisionRadio, String(decisionLabel));
    this.selectedDecisionRadio = decisionRadio;
    return decisionRadio;
  }

  async submitDecision(): Promise<void> {
    await this.submitButton.click();

    if (!this.selectedDecisionRadio) {
      return;
    }

    const validationErrorVisible = await this.noDecisionSelectedError
      .waitFor({ state: 'visible', timeout: 1_000 })
      .then(() => true)
      .catch(() => false);

    if (validationErrorVisible) {
      await this.selectedDecisionRadio.click();
      await this.submitButton.click();
    }

    await expect(this.confirmDecisionHeading).toBeVisible();
  }

  async confirmDecision(): Promise<void> {
    await this.confirmButton.click();
  }

  /**
   * The loading spinner overlay intercepts pointer events, so a tab click must wait for it to clear.
   * A service-error page means the tab can never become usable, so fail with that state instead.
   */
  private async waitForTabToBeClickable(tabName: string): Promise<void> {
    await this.waitForSpinnerToHide(TAB_READY_TIMEOUT_MS);
    const serviceErrorMessage = await this.serviceErrorMessage();
    if (serviceErrorMessage) {
      throw new Error(`Cannot open the ${tabName} tab because the current view shows: ${serviceErrorMessage}`);
    }
  }

  // Count visible overlays: a single-element visibility probe errors on multiple matches, which would read as hidden.
  async waitForSpinnerToHide(timeoutMs = 15_000): Promise<void> {
    await expect(this.loadingSpinnerOverlay.filter({ visible: true }), `Loading spinner still visible after ${timeoutMs}ms`).toHaveCount(0, {
      timeout: timeoutMs
    });
  }

  async getOrganisationNameFromDetails(): Promise<string> {
    const organisationName = await this.organisationNameSummaryValue.innerText();

    return organisationName.trim();
  }

  async deleteActiveOrganisation(): Promise<void> {
    const detailsDeleteButtonVisible = await this.deleteOrganisationDetailsButton.isVisible().catch(() => false);
    if (detailsDeleteButtonVisible) {
      await this.deleteOrganisationDetailsButton.click();
      return;
    }

    await this.deleteOrganisationConfirmButton.click();
  }

  async openNewPbasTab(): Promise<void> {
    await this.waitForTabToBeClickable('New PBAs');
    await this.newPbasTab.click();
    await expect(this.pendingPbasPanel).toBeVisible();
    await this.waitForSpinnerToHide(60_000);
  }

  async openPendingOrganisationsTab(): Promise<void> {
    await this.waitForTabToBeClickable('New registrations');
    await this.pendingOrganisationsTab.click();
    await expect(this.pendingOverviewPanel).toBeVisible();
    await this.waitForSpinnerToHide(60_000);
  }

  async openActiveOrganisationsTab(): Promise<void> {
    await this.waitForTabToBeClickable('Active organisations');
    const routeWait = ACTIVE_ORGANISATIONS_ROUTE_PATTERN.test(this.page.url())
      ? Promise.resolve()
      : this.page.waitForURL(ACTIVE_ORGANISATIONS_ROUTE_PATTERN);

    await Promise.all([
      routeWait,
      this.activeOrganisationsTab.click()
    ]);
    await expect(this.activeOrganisationsPanel).toBeVisible();
    await this.waitForActiveOrganisationResults();
  }

  async openUsersTab(): Promise<void> {
    await this.waitForTabToBeClickable('Users');
    await this.usersTabLink.click();
  }

  async waitForUserRows(): Promise<void> {
    await this.usersTableRows.first().waitFor({ state: 'visible' });
  }
}
