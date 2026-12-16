import { test, expect } from '../page-objects/page.fixtures';
import { accessibilityCheck } from '../helpers/accessibility';
import { openAccessibilityMockApp, setupAccessibilityMockSession } from './helpers/accessibility-mock-session';

const servicePages = [
  ['/cookies', 'Cookies'],
  ['/privacy-policy', 'Privacy policy'],
  ['/terms-and-conditions', 'Terms and conditions'],
  ['/sitemap', 'Site map'],
  ['/accessibility', /Accessibility statement/i],
  ['/access-denied', 'You cannot use Approve Organisation with this account'],
  ['/service-down', 'Sorry, there is a problem with the service'],
  ['/not-authorised', /not authorised to perform this action/],
  ['/signed-out', 'We have signed you out']
] as const;

test.describe('Approve Organisations service pages', { tag: ['@accessibility'] }, () => {
  for (const [path, heading] of servicePages) {
    test(path, async ({ page }, testInfo) => {
      await setupAccessibilityMockSession(page);
      await openAccessibilityMockApp(page, path);
      await expect(page).toHaveURL((url) => url.pathname === path);
      await expect.soft(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible({ timeout: 3_000 });
      await accessibilityCheck(page, `Service pages / ${path}`, testInfo);
    });
  }
});
