import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { giveOwnAddress } from "./own-address";

/**
 * Accessibility of the signed-in pages. Like account.spec.ts these need email
 * sign-in, which is only on in development and CI, so they skip themselves
 * anywhere else.
 */
test.use({ colorScheme: "light", reducedMotion: "reduce" });

async function emailSignInOrSkip(page: Page) {
  await giveOwnAddress(page);
  const response = await page.goto("/sign-in");
  test.skip(response?.status() === 404, "Accounts are not enabled here.");
  test.skip(
    (await page.getByRole("button", { name: "Create account" }).count()) === 0,
    "Email sign-in is only on in development and CI.",
  );
}

async function signUp(page: Page) {
  await emailSignInOrSkip(page);
  await page.getByLabel("Email").fill(`reader-${Date.now()}@example.com`);
  await page.getByLabel("Password").fill("a-long-test-password");
  await page.getByRole("button", { name: "Create account" }).click();
  // The first request to a fresh test server also starts its database.
  await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible(
    { timeout: 30_000 },
  );
}

async function seriousProblems(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  return violations
    .filter(({ impact }) => impact === "serious" || impact === "critical")
    .map(
      ({ id, help, nodes }) =>
        `${id}: ${help} (${nodes.map((node) => node.target.join(" ")).join(", ")})`,
    );
}

test("the account page has no serious accessibility problems", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await signUp(page);
  expect(await seriousProblems(page)).toEqual([]);

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await seriousProblems(page)).toEqual([]);
});

test("the account menu works from the keyboard", async ({ page }) => {
  test.setTimeout(90_000);
  await signUp(page);
  // While the menu is open the rest of the page is hidden from screen readers,
  // the button included, so the lookup has to see hidden elements too.
  const trigger = page.getByRole("button", {
    name: /account menu for /i,
    includeHidden: true,
  });
  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("menu")).toBeVisible();

  await page.keyboard.press("ArrowDown");
  await expect(
    page.getByRole("menuitem").and(page.locator(":focus")),
  ).toHaveCount(1);

  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toBeHidden();
  await expect(trigger).toBeFocused();
});

test("a failed sign-in is announced", async ({ page }) => {
  await emailSignInOrSkip(page);
  await page.getByLabel("Email").fill(`nobody-${Date.now()}@example.com`);
  await page.getByLabel("Password").fill("a-long-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  // Filtered by text, because Next's route announcer is an empty alert too.
  const error = page.getByRole("alert").filter({ hasText: /\S/ });
  await expect(error).toBeVisible({ timeout: 30_000 });
});

test("a failed sign-in marks the fields that need fixing", async ({ page }) => {
  await emailSignInOrSkip(page);
  await page.getByLabel("Email").fill(`nobody-${Date.now()}@example.com`);
  await page.getByLabel("Password").fill("a-long-test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  // Filtered by text, because Next's route announcer is an empty alert too.
  const error = page.getByRole("alert").filter({ hasText: /\S/ });
  await expect(error).toBeVisible({ timeout: 30_000 });
  const email = page.getByLabel("Email");
  await expect(email).toHaveAttribute("aria-invalid", "true");
  await expect(email).toHaveAccessibleDescription(await error.innerText());
  await expect(page.getByLabel("Password")).toHaveAccessibleDescription(
    /At least 8 characters/,
  );
});

test("the delete confirmation takes focus and Escape backs out", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await signUp(page);
  const open = page.getByRole("button", { name: "Delete all saved reports" });
  await open.click();
  const dialog = page.getByRole("alertdialog", {
    name: /This deletes every saved report/,
  });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(open).toBeFocused();
});

test("Delete all empties the saved reports list", async ({ page }) => {
  test.setTimeout(180_000);
  await signUp(page);

  await page.goto("/viewer?example=1");
  await expect(page.getByText("3 of 7 tests outside the range")).toBeVisible({
    timeout: 30_000,
  });
  await page.getByRole("button", { name: "Save to my account" }).click();
  await page
    .getByRole("dialog", { name: "Save this report to your account?" })
    .getByRole("button", { name: "Save", exact: true })
    .click();
  const saved = page.getByText("Saved.");
  await expect(saved).toBeVisible({ timeout: 120_000 });
  await expect(saved).toBeFocused();

  await page.getByRole("link", { name: "See your reports" }).click();
  const reports = page.getByRole("region", { name: "Saved reports" });
  await expect(
    reports.getByRole("link", { name: /Example discharge summary/ }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Delete all saved reports" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Yes, delete" })
    .click();
  await expect(page.getByText("Deleted 1 saved report.")).toBeVisible();
  // The list follows the server without a reload.
  await expect(reports.getByText("Nothing saved yet")).toBeVisible();
});
