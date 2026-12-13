import { expect, test } from "@playwright/test";

import { giveOwnAddress } from "./own-address";

/**
 * The whole account journey in a real browser: create an account, save the
 * example report, find it again, search it, delete it, and delete the account.
 *
 * It needs email sign-in, which only exists in development and CI
 * (AUTH_EMAIL_PASSWORD=1), so it skips itself anywhere else, such as a Vercel
 * preview.
 */
test("a reader saves a report, finds it in their account, and deletes it all", async ({
  page,
}) => {
  test.setTimeout(180_000);

  await giveOwnAddress(page);
  const signIn = await page.goto("/sign-in");
  test.skip(signIn?.status() === 404, "Accounts are not enabled here.");
  const create = page.getByRole("button", { name: "Create account" });
  test.skip(
    (await create.count()) === 0,
    "Email sign-in is only on in development and CI.",
  );

  await page.getByLabel("Email").fill(`reader-${Date.now()}@example.com`);
  await page.getByLabel("Password").fill("a-long-test-password");
  await create.click();

  // The first request to a fresh test server also starts its database.
  await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible(
    { timeout: 30_000 },
  );
  await expect(page.getByText("Nothing saved yet")).toBeVisible();

  // Save the example report. The search vectors are made on this device.
  await page.goto("/viewer?example=1");
  await expect(page.getByText("3 of 7 tests outside the range")).toBeVisible({
    timeout: 30_000,
  });
  await page.getByRole("button", { name: "Save to my account" }).click();
  const dialog = page.getByRole("dialog", {
    name: "Save this report to your account?",
  });
  await expect(dialog).toContainText("The PDF itself stays on your device");
  await expect(dialog).toContainText("next steps, so your account can remind");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved.")).toBeVisible({ timeout: 120_000 });

  // It shows up in the account, and search across reports finds it.
  await page.getByRole("link", { name: "See your reports" }).click();
  const savedReports = page.getByRole("region", { name: "Saved reports" });
  await expect(
    savedReports.getByRole("link", { name: /Example discharge summary/ }),
  ).toBeVisible();
  // Its dated next steps are listed, overdue since the sample is from 2015.
  const overdue = page.getByRole("list", { name: /Overdue/ });
  await expect(overdue.getByRole("listitem")).toHaveCount(3);
  await overdue
    .getByRole("button", { name: /^Mark done:/ })
    .first()
    .click();
  await expect(overdue.getByRole("listitem")).toHaveCount(2);

  await page.getByLabel("Search your saved reports").fill("liver enzymes");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(
    page
      .getByRole("link", { name: /Example discharge summary, page \d/ })
      .first(),
  ).toBeVisible({ timeout: 60_000 });

  // The saved copy reads back with its lab results.
  await savedReports
    .getByRole("link", { name: /Example discharge summary/ })
    .first()
    .click();
  await expect(
    page.getByRole("heading", { name: "Lab results" }),
  ).toBeVisible();
  await expect(page.getByRole("cell", { name: "ALT" }).first()).toBeVisible();

  // Delete the report, then the account. Deleting one report asks first, and
  // backing out with Cancel or Escape leaves it where it was.
  await page.getByRole("link", { name: "Your account" }).click();
  const trash = page.getByRole("button", {
    name: "Delete Example discharge summary",
  });
  const ask = page.getByRole("group", {
    name: "Delete Example discharge summary?",
  });
  await trash.click();
  await expect(ask.getByRole("button", { name: "Cancel" })).toBeFocused();
  await ask.getByRole("button", { name: "Cancel" }).click();
  await expect(trash).toBeFocused();
  await trash.press("Enter");
  await page.keyboard.press("Escape");
  await expect(ask).toBeHidden();
  await expect(trash).toBeFocused();

  await trash.click();
  await ask.getByRole("button", { name: "Yes, delete" }).click();
  await expect(page.getByText("Nothing saved yet")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Saved reports" }),
  ).toBeFocused();

  await page
    .getByRole("button", { name: "Delete my account and data" })
    .click();
  await page.getByRole("button", { name: "Yes, delete" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
});

test("account pages ask a signed-out reader to sign in", async ({ page }) => {
  const signIn = await page.goto("/sign-in");
  test.skip(signIn?.status() === 404, "Accounts are not enabled here.");

  await page.goto("/account");
  await expect(page).toHaveURL(
    /\/sign-in\?next=%2Faccount|\/sign-in\?next=\/account/,
  );
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});
