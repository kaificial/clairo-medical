import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * Accessibility in the report viewer beyond the automatic scan: the keyboard,
 * where focus goes, what screen readers hear, motion and small screens. Every
 * AI route is mocked, as in viewer.spec.ts.
 */
test.use({ colorScheme: "light", reducedMotion: "reduce" });

function ndjson(...events: object[]): string {
  return events.map((event) => `${JSON.stringify(event)}\n`).join("");
}

async function openExample(page: Page) {
  await page.goto("/viewer?example=1");
  await expect(page.getByText("3 of 7 tests outside the range")).toBeVisible({
    timeout: 30_000,
  });
}

const pageIndicator = (page: Page) => page.getByText(/^\d+ \/ 3$/);

const focusIsLost = (page: Page) =>
  page.evaluate(
    () => !document.activeElement || document.activeElement === document.body,
  );

async function mockChat(page: Page, ...events: object[]) {
  await page.route("**/api/chat", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/x-ndjson",
      headers: { "x-answer-id": "answer-1" },
      body: ndjson(...events),
    }),
  );
}

async function openAsk(page: Page) {
  await openExample(page);
  await page.getByRole("tab", { name: "Ask" }).click();
  return page.getByRole("tabpanel", { name: "Ask" });
}

async function selectTerm(page: Page, term: string) {
  await page
    .locator(".textLayer span:not(:has(span))", {
      hasText: new RegExp(`^${term}$`),
    })
    .first()
    .evaluate((span) => {
      span.scrollIntoView({ block: "center" });
      const range = document.createRange();
      range.selectNodeContents(span);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    });
}

async function mockDefine(page: Page) {
  await page.route("**/api/define", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/x-ndjson",
      body: ndjson({ type: "delta", text: "A kidney infection [p.1]." }),
    }),
  );
}

test.describe("the document", () => {
  test("every tab points at the panel it opens", async ({ page }) => {
    await openExample(page);
    const tabs = page.getByRole("tablist").getByRole("tab");
    for (const tab of await tabs.all()) {
      const name = (await tab.textContent())?.trim() ?? "";
      const controls = await tab.getAttribute("aria-controls");
      expect(controls, `${name} has aria-controls`).toBeTruthy();
      await tab.click();
      await expect(page.locator(`#${controls}`)).toHaveAttribute(
        "role",
        "tabpanel",
      );
      await expect(page.locator(`#${controls}`)).toBeVisible();
    }
  });

  test("pages turn from the keyboard and the page number is read out", async ({
    page,
  }) => {
    await openExample(page);
    const document = page.getByRole("region", {
      name: /^Document, page 1 of 3/,
    });
    await document.focus();

    await page.keyboard.press("ArrowRight");
    await expect(pageIndicator(page)).toHaveText("2 / 3");
    await expect(
      page.getByRole("region", { name: /^Document, page 2 of 3/ }),
    ).toBeVisible();
    await page.keyboard.press("End");
    await expect(pageIndicator(page)).toHaveText("3 / 3");
    await page.keyboard.press("Home");
    await expect(pageIndicator(page)).toHaveText("1 / 3");

    const live = await pageIndicator(page).evaluate(
      (el) => el.closest("[aria-live]")?.getAttribute("aria-live") ?? null,
    );
    expect(live).toBe("polite");
  });

  test("search says when nothing matches, and / jumps to it", async ({
    page,
  }) => {
    await openExample(page);
    const search = page.getByRole("searchbox", { name: "Search this report" });
    await search.fill("zzzzq");
    await expect(
      page.getByRole("status").filter({ hasText: "Nothing in this report" }),
    ).toHaveText("Nothing in this report matches that.");

    await page.getByRole("tab", { name: "Lab results" }).focus();
    await page.keyboard.press("/");
    await expect(search).toBeFocused();
  });

  test("/ only jumps to search from inside the viewer", async ({ page }) => {
    await openExample(page);
    const search = page.getByRole("searchbox", { name: "Search this report" });
    const home = page.getByRole("banner").getByRole("link", { name: "Clairo" });
    await home.focus();
    await page.keyboard.press("/");
    await expect(home).toBeFocused();
    await expect(search).not.toBeFocused();
  });

  test("the arrow keys move through search results", async ({ page }) => {
    await openExample(page);
    const search = page.getByRole("searchbox", { name: "Search this report" });
    await search.fill("ALT");
    const results = page
      .getByRole("region", { name: "Search results" })
      .getByRole("button");
    await expect(results.first()).toBeVisible();
    await search.press("ArrowDown");
    await expect(results.first()).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(search).toBeFocused();
  });

  test("zoomed in, left and right scroll the page instead of turning it", async ({
    page,
  }) => {
    await openExample(page);
    const document = page.getByRole("region", { name: /^Document/ });
    await document.focus();
    for (let step = 0; step < 6; step += 1) await page.keyboard.press("+");
    await expect
      .poll(() => document.evaluate((el) => el.scrollWidth - el.clientWidth))
      .toBeGreaterThan(0);

    await page.keyboard.press("ArrowRight");
    await expect(pageIndicator(page)).toHaveText("1 / 3");
    await expect
      .poll(() => document.evaluate((el) => el.scrollLeft))
      .toBeGreaterThan(0);
    await page.keyboard.press("PageDown");
    await expect(pageIndicator(page)).toHaveText("2 / 3");
  });

  test("lab results don't slide in when less motion is asked for", async ({
    page,
  }) => {
    await openExample(page);
    const row = page
      .getByRole("tabpanel", { name: "Lab results" })
      .getByRole("listitem")
      .first();
    await expect(row).toHaveCSS("animation-name", "none");
  });

  test("tabs move with the arrow keys", async ({ page }) => {
    await openExample(page);
    await page.getByRole("tab", { name: "Lab results" }).focus();
    await page.keyboard.press("ArrowRight");
    const next = page.getByRole("tab", { name: "Next steps" });
    await expect(next).toBeFocused();
    await expect(next).toHaveAttribute("aria-selected", "true");
  });

  test("the hidden file picker is not a separate Tab stop", async ({
    page,
  }) => {
    await page.goto("/viewer");
    await expect(page.getByLabel("Choose a PDF report")).toHaveAttribute(
      "tabindex",
      "-1",
    );
  });

  test("a PDF that can't be opened says so out loud", async ({ page }) => {
    await page.goto("/viewer");
    await page.locator('input[type="file"]').setInputFiles({
      name: "broken.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.7\nthis is not really a pdf"),
    });
    await expect(page.getByText(/This file could not be opened/)).toBeVisible({
      timeout: 10_000,
    });
    await expect(
      page.getByRole("main").getByRole("alert").first(),
    ).toContainText("could not be opened");
    // Nothing is left saying it is still reading the report.
    await expect(page.getByText("Reading the report...")).toHaveCount(0);
    await expect(
      page.getByRole("searchbox", { name: "Search this report" }),
    ).toHaveAttribute("placeholder", "This report's text could not be read");
  });
});

test.describe("the explanation popup", () => {
  test("opening it from the keyboard moves focus into it", async ({ page }) => {
    await mockDefine(page);
    await openExample(page);
    await selectTerm(page, "Pyelonephritis");
    await page
      .getByRole("group", { name: 'Explain or define "Pyelonephritis"' })
      .getByRole("button", { name: /Explain/ })
      .press("Enter");
    const panel = page.getByRole("dialog", {
      name: "What Pyelonephritis means",
    });
    await expect(panel).toContainText("A kidney infection");
    await expect(panel).toBeFocused();

    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(page.getByRole("region", { name: /^Document/ })).toBeFocused();
  });

  test("it doesn't zoom in when less motion is asked for", async ({ page }) => {
    await mockDefine(page);
    await openExample(page);
    await selectTerm(page, "Pyelonephritis");
    await page
      .getByRole("group", { name: 'Explain or define "Pyelonephritis"' })
      .getByRole("button", { name: /Explain/ })
      .click();
    const panel = page.getByRole("dialog", {
      name: "What Pyelonephritis means",
    });
    await expect(panel).toHaveCSS("animation-name", "none");
  });
});

test.describe("next steps", () => {
  test("a failed AI read is announced", async ({ page }) => {
    await page.route("**/api/actions", (route) =>
      route.fulfill({
        status: 500,
        contentType: "application/json",
        body: "{}",
      }),
    );
    await openExample(page);
    await page.getByRole("tab", { name: "Next steps" }).click();
    const panel = page.getByRole("tabpanel", { name: "Next steps" });
    await panel
      .getByRole("button", { name: "Find medicine changes with AI" })
      .click();
    await expect(panel.getByRole("alert")).toContainText("The request failed");
  });
});

test.describe("asking a question", () => {
  test("Enter sends the question", async ({ page }) => {
    let question: string | undefined;
    await page.route("**/api/chat", (route) => {
      question = (route.request().postDataJSON() as { question?: string })
        .question;
      return route.fulfill({
        status: 200,
        contentType: "application/x-ndjson",
        body: ndjson({ type: "delta", text: "Hello." }),
      });
    });
    const ask = await openAsk(page);
    await ask.getByRole("textbox", { name: /ask a question/i }).fill("Hi");
    await page.keyboard.press("Enter");
    await expect(ask.locator("article")).toContainText("Hello.");
    expect(question).toBe("Hi");
  });

  test("an error part way through is announced and keeps what was written", async ({
    page,
  }) => {
    await mockChat(
      page,
      { type: "delta", text: "Your ALT " },
      { type: "error", message: "The AI model is busy." },
    );
    const ask = await openAsk(page);
    await ask.getByRole("textbox", { name: /ask a question/i }).fill("ALT?");
    await ask.getByRole("button", { name: "Send question" }).click();
    await expect(ask.getByRole("alert")).toHaveText("The AI model is busy.");
    await expect(ask.locator("article")).toContainText("Your ALT");
  });

  test("the answer style controls are labelled and used", async ({ page }) => {
    let style: { level?: string; language?: string } | undefined;
    await page.route("**/api/chat", (route) => {
      style = (route.request().postDataJSON() as { style?: typeof style })
        .style;
      return route.fulfill({
        status: 200,
        contentType: "application/x-ndjson",
        body: ndjson({ type: "delta", text: "Hola." }),
      });
    });
    const ask = await openAsk(page);
    await ask
      .getByRole("combobox", { name: "Reading level" })
      .selectOption("detailed");
    await ask
      .getByRole("combobox", { name: "Answer language" })
      .selectOption("es");
    await ask.getByRole("textbox", { name: /ask a question/i }).fill("ALT?");
    await ask.getByRole("button", { name: "Send question" }).click();
    await expect(ask.locator("article")).toContainText("Hola.");
    expect(style?.level).toBe("detailed");
    expect(style?.language).toBe("es");
  });

  test("the feedback buttons have names", async ({ page }) => {
    await mockChat(page, { type: "delta", text: "Your ALT is high [p.2]." });
    const ask = await openAsk(page);
    await ask.getByRole("textbox", { name: /ask a question/i }).fill("ALT?");
    await ask.getByRole("button", { name: "Send question" }).click();
    await expect(
      ask.getByRole("button", { name: "Helpful", exact: true }),
    ).toBeVisible();
    await expect(
      ask.getByRole("button", { name: "Not helpful" }),
    ).toBeVisible();
  });

  test("focus is back in the question box once the answer is in", async ({
    page,
  }) => {
    await mockChat(page, { type: "delta", text: "Your ALT is high." });
    const ask = await openAsk(page);
    const input = ask.getByRole("textbox", { name: /ask a question/i });
    await input.fill("ALT?");
    await input.press("Enter");
    await expect(ask.locator("article")).toContainText("Your ALT is high.");
    await expect(input).toBeFocused();
  });

  test("the answer is read out when it arrives", async ({ page }) => {
    await mockChat(page, { type: "delta", text: "Your ALT is high." });
    const ask = await openAsk(page);
    await ask.getByRole("textbox", { name: /ask a question/i }).fill("ALT?");
    await ask.getByRole("button", { name: "Send question" }).click();
    await expect(ask.locator("article")).toContainText("Your ALT is high.");
    await expect(
      ask.locator('[aria-live="polite"], [role="log"], [role="status"]'),
    ).toContainText(["Answer: Your ALT is high."]);
  });

  test("a page reference in an answer says which page it opens", async ({
    page,
  }) => {
    await mockChat(page, { type: "delta", text: "Your ALT is high [p.2]." });
    const ask = await openAsk(page);
    await ask.getByRole("textbox", { name: /ask a question/i }).fill("ALT?");
    await ask.getByRole("button", { name: "Send question" }).click();
    await expect(ask.locator("article")).toContainText("Your ALT is high");
    await expect(
      ask.getByRole("button", { name: "p.2, go to page 2" }),
    ).toBeVisible();
  });

  test("choosing Not helpful keeps focus on the feedback", async ({ page }) => {
    await page.route("**/api/feedback", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: "{}",
      }),
    );
    await mockChat(page, { type: "delta", text: "Your ALT is high." });
    const ask = await openAsk(page);
    await ask.getByRole("textbox", { name: /ask a question/i }).fill("ALT?");
    await ask.getByRole("button", { name: "Send question" }).click();
    await ask.getByRole("button", { name: "Not helpful" }).click();
    await expect(ask.getByRole("button", { name: "Wrong" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(ask.getByText("Thanks for the feedback.")).toBeFocused();
  });

  test("Stop ends an answer and keeps focus on the same button", async ({
    page,
  }) => {
    // The answer never arrives, so it is still on its way when Stop is pressed.
    await page.route("**/api/chat", () => new Promise<void>(() => {}));
    const ask = await openAsk(page);
    const input = ask.getByRole("textbox", { name: /ask a question/i });
    await input.fill("ALT?");
    await input.press("Enter");
    const stop = ask.getByRole("button", { name: "Stop answer" });
    await stop.focus();
    await page.keyboard.press("Enter");
    await expect(ask.getByText("Stopped.", { exact: true })).toBeVisible();
    await expect(
      ask.getByRole("button", { name: "Send question" }),
    ).toBeFocused();
  });

  test("an answer in Spanish is marked as Spanish", async ({ page }) => {
    await mockChat(page, { type: "delta", text: "Su ALT está alta." });
    const ask = await openAsk(page);
    await ask
      .getByRole("combobox", { name: "Answer language" })
      .selectOption("es");
    await ask.getByRole("textbox", { name: /ask a question/i }).fill("ALT?");
    await ask.getByRole("button", { name: "Send question" }).click();
    await expect(ask.locator('article [lang="es"]')).toContainText(
      "Su ALT está alta.",
    );
  });

  test("when the AI is switched off, the reader is told", async ({ page }) => {
    await page.route("**/api/chat", (route) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: "{}",
      }),
    );
    const ask = await openAsk(page);
    await ask.getByRole("textbox", { name: /ask a question/i }).fill("ALT?");
    const answered = page.waitForResponse("**/api/chat");
    await ask.getByRole("button", { name: "Send question" }).click();
    await answered;
    const message = ask.getByRole("status").filter({
      hasText: "Questions aren't available right now.",
    });
    await expect(message).toBeVisible();
    await expect(message).toBeFocused();
  });
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the viewer fits the screen without sideways scrolling", async ({
    page,
  }) => {
    await openExample(page);
    // Measured again until layout settles, since a busy machine can catch a
    // page part way through drawing.
    await expect
      .poll(
        () =>
          page.evaluate(
            () => document.documentElement.scrollWidth - window.innerWidth,
          ),
        { timeout: 3_000 },
      )
      .toBeLessThanOrEqual(0);
  });

  test("the viewer passes the automatic scan", async ({ page }) => {
    await openExample(page);
    const { violations } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(
      violations
        .filter(({ impact }) => impact === "serious" || impact === "critical")
        .map(({ id }) => id),
    ).toEqual([]);
  });

  test("jumping to a lab result's page brings the page into view", async ({
    page,
  }) => {
    await openExample(page);
    await page.getByRole("button", { name: /^ALT/ }).click();
    await expect(pageIndicator(page)).toHaveText("2 / 3");
    // Most of it, not just an edge: the list sits right below the report.
    await expect(
      page.getByRole("region", { name: /^Document/ }),
    ).toBeInViewport({ ratio: 0.5 });
  });

  test("hiding the tips keeps keyboard focus in place", async ({ page }) => {
    await openExample(page);
    const tips = page.getByRole("complementary", { name: "Getting started" });
    await tips.getByRole("button", { name: "Hide these tips" }).press("Enter");
    await expect(tips).toBeHidden();
    expect(await focusIsLost(page)).toBe(false);
  });

  test("Escape hides the tips", async ({ page }) => {
    await openExample(page);
    const tips = page.getByRole("complementary", { name: "Getting started" });
    await tips.getByRole("button", { name: "Hide these tips" }).focus();
    await page.keyboard.press("Escape");
    await expect(tips).toBeHidden();
    await expect(page.getByRole("main")).toBeFocused();
  });
});
