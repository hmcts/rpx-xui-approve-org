import { test as base } from '@playwright/test';
import { flushPendingServiceFailures, listenForBrowserServiceFailures } from '../common/analytics/serviceFailure';
import { ErrorPage, OrganisationApprovalsPage, UpdatePbaPage } from './pages';

export interface PageFixtures {
  errorPage: ErrorPage;
  organisationApprovalsPage: OrganisationApprovalsPage;
  updatePbaPage: UpdatePbaPage;
}

export const pageFixtures: Parameters<typeof base.extend<PageFixtures>>[0] = {
  errorPage: async ({ page }, use) => {
    await use(new ErrorPage(page));
  },

  organisationApprovalsPage: async ({ page }, use) => {
    await use(new OrganisationApprovalsPage(page));
  },

  updatePbaPage: async ({ page }, use) => {
    await use(new UpdatePbaPage(page));
  }
};

/**
 * Auto fixture: records browser responses with status >= 400 (or slow ones) and attaches them as `service-failure`
 * evidence when the test did not pass. Fail-open; it never changes a test outcome.
 */
export const analyticsFixtures: Parameters<typeof base.extend<{ analyticsServiceFailures: void }>>[0] = {
  analyticsServiceFailures: [
    async ({ page }, use, testInfo) => {
      const listener = listenForBrowserServiceFailures(page);
      await flushPendingServiceFailures(testInfo);
      await use();
      if (['failed', 'timedOut', 'interrupted'].includes(testInfo.status ?? '')) {
        await listener.flush(testInfo);
      }
    },
    { auto: true }
  ]
};

export const test = base.extend<PageFixtures & { analyticsServiceFailures: void }>({ ...pageFixtures, ...analyticsFixtures });

export { expect } from '@playwright/test';
