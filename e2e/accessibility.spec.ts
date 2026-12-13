import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// Rows fade in as they arrive. Measured mid fade, text looks fainter than it
// is, so these checks run with motion reduced and measure the settled page.
test.use({ colorScheme: "light", reducedMotion: "reduce" });

/**
 * Runs the axe accessibility checker over each kind of page and fails on any
 * serious or critical problem: missing labels, unreadable contrast, broken
 * structure for screen readers and the like.
 */
async function problems(page: Page) {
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

for (const path of ["/", "/privacy", "/terms", "/this-page-does-not-exist"]) {
  test(`${path} has no serious accessibility problems`, async ({ page }) => {
    await page.goto(path);
    expect(await problems(page)).toEqual([]);
  });
}

test("the viewer, with a report open, has no serious accessibility problems", async ({
  page,
}) => {
  await page.goto("/viewer?example=1");
  await expect(page.getByText("3 of 7 tests outside the range")).toBeVisible({
    timeout: 30_000,
  });
  expect(await problems(page)).toEqual([]);
});

test("the next steps panel has no serious accessibility problems", async ({
  page,
}) => {
  await page.goto("/viewer?example=1");
  await expect(page.getByText("3 of 7 tests outside the range")).toBeVisible({
    timeout: 30_000,
  });
  await page.getByRole("tab", { name: "Next steps" }).click();
  await expect(
    page.getByRole("tabpanel", { name: "Next steps" }),
  ).toBeVisible();
  expect(await problems(page)).toEqual([]);
});

test("the sign-in page has no serious accessibility problems", async ({
  page,
}) => {
  const response = await page.goto("/sign-in");
  test.skip(response?.status() === 404, "Accounts are not enabled here.");
  expect(await problems(page)).toEqual([]);
});

test.describe("in dark mode", () => {
  test.use({ colorScheme: "dark" });

  test("the home page and viewer have no serious accessibility problems", async ({
    page,
  }) => {
    // Two pages and two full scans, so it gets more time than one page does.
    test.setTimeout(90_000);
    // The site starts light for everyone, so pick dark the way the theme
    // switch saves it.
    await page.addInitScript(() =>
      window.localStorage.setItem("theme", "dark"),
    );
    await page.goto("/");
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    expect(await problems(page)).toEqual([]);

    await page.goto("/viewer?example=1");
    await expect(page.getByText("3 of 7 tests outside the range")).toBeVisible({
      timeout: 30_000,
    });
    expect(await problems(page)).toEqual([]);
  });
});
