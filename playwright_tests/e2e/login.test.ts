import { test, expect } from '@playwright/test';
import { isAuthenticatedByApi, signIn, signOut } from '../helpers/login';

test.describe('Login and logout', { tag: ['@smoke'] }, () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('login and log out from AO with valid user', async ({ page }) => {
    const rolesCookie = await test.step('Sign in and verify the configured roles cookie', async () => {
      await signIn(page);
      const isAuthenticated = await isAuthenticatedByApi(page);
      expect(isAuthenticated).toBe(true);

      const runtimeConfig = await page.goto(new URL('/api/environment/config', page.url()).href);
      expect(runtimeConfig?.ok()).toBe(true);
      const { cookies: { roles: cookieName } } = await runtimeConfig.json();
      expect(cookieName).toBeTruthy();

      const cookies = await page.context().cookies(page.url());
      const cookie = cookies.find(({ name }) => name === cookieName);
      expect(cookie).toMatchObject({ httpOnly: true });
      return cookie;
    });

    await test.step('Replace a script-readable roles cookie in the current session', async () => {
      const context = page.context();
      const isRoleCookieReadable = () => page.evaluate((cookieName) => {
        return document.cookie.split('; ').some((cookie) => cookie.startsWith(`${cookieName}=`));
      }, rolesCookie.name);

      await context.addCookies([{ ...rolesCookie, value: 'legacy-roles', httpOnly: false }]);
      expect(await isRoleCookieReadable()).toBe(true);

      const userDetails = await page.request.get(new URL('/api/user/details', page.url()).href);
      expect(userDetails.ok()).toBe(true);
      const cookies = await context.cookies(page.url());
      expect(cookies.find(({ name }) => name === rolesCookie.name)).toMatchObject({ httpOnly: true });
      expect(await isRoleCookieReadable()).toBe(false);
    });

    await test.step('Sign out and verify the session and roles cookie are cleared', async () => {
      const aoUrl = page.url();
      await signOut(page);
      const isAuthenticated = await isAuthenticatedByApi(page);
      expect(isAuthenticated).toBe(false);
      const cookies = await page.context().cookies(aoUrl);
      expect(cookies.find(({ name }) => name === rolesCookie.name)).toBeUndefined();
    });
  });
});
