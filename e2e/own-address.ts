import type { Page } from "@playwright/test";

/**
 * Better Auth allows only 3 sign-ins or sign-ups every 10 seconds from one
 * address, and every test comes from localhost. Giving each test a made-up
 * address of its own stops tests running side by side from using up each
 * other's allowance. The app's limits stay exactly as they are.
 */
export async function giveOwnAddress(page: Page) {
  const part = () => Math.floor(Math.random() * 254) + 1;
  const address = `10.${part()}.${part()}.${part()}`;
  await page.route("**/api/auth/**", (route) =>
    route.continue({
      headers: { ...route.request().headers(), "x-forwarded-for": address },
    }),
  );
}
