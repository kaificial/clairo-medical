import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * The automatic scan in accessibility.spec.ts catches missing labels and poor
 * contrast. These tests cover what it can't see: page structure for screen
 * readers, the keyboard, focus, motion and small screens.
 */
test.use({ colorScheme: "light", reducedMotion: "reduce" });

const pages = [
  { path: "/", heading: /your medical report/i },
  { path: "/privacy", heading: "Privacy" },
  { path: "/terms", heading: "Terms" },
  { path: "/this-page-does-not-exist", heading: "There is nothing here" },
];

for (const { path, heading } of pages) {
  test(`${path} has one of each landmark and a single main heading`, async ({
    page,
  }) => {
    await page.goto(path);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("banner")).toHaveCount(1);
    await expect(page.getByRole("main")).toHaveCount(1);
    await expect(page.getByRole("contentinfo")).toHaveCount(1);
    await expect(
      page.getByRole("navigation", { name: "Footer" }),
    ).toBeVisible();

    const h1 = page.getByRole("heading", { level: 1 });
    await expect(h1).toHaveCount(1);
    await expect(h1).toHaveAccessibleName(heading);
  });
}

test("the home page headings step down in order", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", {
      level: 2,
      name: "From a PDF to a plain answer",
    }),
  ).toBeVisible();
  for (const name of [
    "Open a report",
    "Every result checked",
    "Explained in plain words",
  ]) {
    await expect(page.getByRole("heading", { level: 3, name })).toBeVisible();
  }
});

for (const path of ["/", "/this-page-does-not-exist"]) {
  test(`the moving pictures on ${path} are hidden from screen readers`, async ({
    page,
  }) => {
    await page.goto(path);
    const canvases = page.locator("canvas");
    await expect(canvases.first()).toBeAttached();
    const exposed = await canvases.evaluateAll(
      (all) =>
        all.filter((canvas) => !canvas.closest('[aria-hidden="true"]')).length,
    );
    expect(exposed).toBe(0);
  });
}

test("the theme switch works from the keyboard and says its state", async ({
  page,
}) => {
  await page.goto("/");
  const toggle = page.getByRole("button", { name: "Dark theme" });
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.focus();
  await page.keyboard.press("Space");
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Enter");
  await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
});

test("the header marks the page you are on", async ({ page }) => {
  await page.goto("/privacy");
  const banner = page.getByRole("banner");
  await expect(banner.getByRole("link", { name: "Privacy" })).toHaveAttribute(
    "aria-current",
    "page",
  );
});

/** Counts every animation frame the page asks for, from the first script on. */
async function countFrames(page: Page) {
  await page.addInitScript(() => {
    const counted = window as unknown as { __frames: number };
    counted.__frames = 0;
    const original = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) => {
      counted.__frames += 1;
      return original(callback);
    };
  });
}

/**
 * Counts animation frames for a second. Readers who ask their system for less
 * motion should get still pictures, not just slower ones.
 */
async function framesInOneSecond(page: Page) {
  await page.waitForLoadState("networkidle");
  return page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const start = (window as unknown as { __frames: number }).__frames;
        setTimeout(
          () =>
            resolve(
              (window as unknown as { __frames: number }).__frames - start,
            ),
          1000,
        );
      }),
  );
}

test("the home page animations stop when less motion is asked for", async ({
  page,
}) => {
  await countFrames(page);

  await page.goto("/");
  const still = await framesInOneSecond(page);

  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.reload();
  const moving = await framesInOneSecond(page);

  expect(moving).toBeGreaterThan(20);
  expect(still).toBeLessThan(moving / 4);
});

test("the footer button pauses the animations and remembers it", async ({
  page,
}) => {
  await countFrames(page);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  const moving = await framesInOneSecond(page);

  const pause = page
    .getByRole("contentinfo")
    .getByRole("button", { name: "Pause animations" });
  await expect(pause).toHaveAttribute("aria-pressed", "false");
  await pause.click();
  await expect(pause).toHaveAttribute("aria-pressed", "true");
  const paused = await framesInOneSecond(page);

  await page.reload();
  await expect(pause).toHaveAttribute("aria-pressed", "true");
  const afterReload = await framesInOneSecond(page);

  expect(moving).toBeGreaterThan(20);
  expect(paused).toBeLessThan(moving / 4);
  expect(afterReload).toBeLessThan(moving / 4);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  for (const { path } of pages) {
    test(`${path} fits the screen and passes the automatic scan`, async ({
      page,
    }) => {
      await page.goto(path);
      // Measured again until layout settles, since a busy machine can catch a
      // page part way through drawing.
      await expect
        .poll(() =>
          page.evaluate(
            () => document.documentElement.scrollWidth - window.innerWidth,
          ),
        )
        .toBeLessThanOrEqual(0);

      const { violations } = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();
      expect(
        violations
          .filter(({ impact }) => impact === "serious" || impact === "critical")
          .map(({ id }) => id),
      ).toEqual([]);
    });
  }

  test("the header controls are big enough to tap", async ({ page }) => {
    await page.goto("/");
    const box = await page
      .getByRole("button", { name: "Dark theme" })
      .boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(24);
    expect(box?.height).toBeGreaterThanOrEqual(24);

    const footer = page.getByRole("navigation", { name: "Footer" });
    for (const name of ["Example report", "Privacy notice", "Terms"]) {
      await expect(footer.getByRole("link", { name })).toBeVisible();
    }
  });
});

test.describe("on a small phone", () => {
  test.use({ viewport: { width: 360, height: 740 } });

  test("the header still fits and keeps its full button names", async ({
    page,
  }) => {
    await page.goto("/");
    await expect
      .poll(() =>
        page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        ),
      )
      .toBeLessThanOrEqual(0);
    await expect(
      page.getByRole("banner").getByRole("link", { name: "Open a report" }),
    ).toBeVisible();
  });
});

test("a skip link jumps past the header to the content", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to content" });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
});

test("the home link in the header says Clairo once", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("banner").getByRole("link", { name: "Clairo", exact: true }),
  ).toBeVisible();
});

test("links inside the privacy notice look like links", async ({ page }) => {
  await page.goto("/privacy");
  const link = page
    .getByRole("main")
    .getByRole("link", { name: "account page" });
  await expect(link).toHaveCSS("text-decoration-line", /underline/);
});

test("opening the example report is announced", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Try the example" }).click();
  await expect(page).toHaveURL(/\/viewer/);
  await expect(page).toHaveTitle("Your report · Clairo");
});
