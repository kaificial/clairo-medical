import { readFile } from "node:fs/promises";

import { expect, test, type Page } from "@playwright/test";

async function openNextSteps(page: Page) {
  await page.goto("/viewer?example=1");
  await expect(page.getByText("3 of 7 tests outside the range")).toBeVisible({
    timeout: 30_000,
  });
  await page.getByRole("tab", { name: "Next steps" }).click();
  return page.getByRole("tabpanel", { name: "Next steps" });
}

test("next steps are read from the report without a model and jump to their page", async ({
  page,
}) => {
  let calledModel = false;
  await page.route("**/api/actions", (route) => {
    calledModel = true;
    return route.abort();
  });

  const panel = await openNextSteps(page);

  await expect(
    panel.getByText("An outpatient referral to Urology has been requested"),
  ).toBeVisible();
  // Two weeks from the discharge date, 14 Oct 2015, worked out in code.
  await expect(panel.getByText("Due around 28 Oct 2015").first()).toBeVisible();

  await panel
    .getByRole("button", { name: /referral to Urology has been requested/ })
    .click();
  await expect(page.getByText(/^2 \/ 3$/)).toBeVisible();
  expect(calledModel).toBe(false);
});

test("dated next steps download as a calendar file", async ({ page }) => {
  const panel = await openNextSteps(page);

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    panel.getByRole("button", { name: "Add to calendar" }).click(),
  ]);

  expect(download.suggestedFilename()).toBe("clairo-next-steps.ics");
  const calendar = await readFile(await download.path(), "utf8");
  expect(calendar).toContain("BEGIN:VCALENDAR");
  expect(calendar).toContain("DTSTART;VALUE=DATE:20151028");
});

test("the AI read adds medicine changes and says what it dropped", async ({
  page,
}) => {
  await page.route("**/api/actions", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        items: [
          {
            kind: "medication",
            action: "Keep taking metformin",
            quote: "Metformin 500mg po BID",
            page: 2,
            timingText: null,
            due: null,
            drug: "Metformin",
            change: "continue",
            urgent: false,
            source: "model",
          },
        ],
        discarded: 1,
      }),
    }),
  );

  const panel = await openNextSteps(page);
  await panel
    .getByRole("button", { name: "Find medicine changes with AI" })
    .click();

  await expect(panel.getByText("Keep taking Metformin")).toBeVisible();
  await expect(
    panel.getByText("1 item was not found on the page and left out."),
  ).toBeVisible();
});

test("the visit brief prints the steps, flagged results and questions", async ({
  page,
}) => {
  // Printing is stubbed so the test can read what would be printed.
  await page.addInitScript(() => {
    window.print = () => {
      document.body.dataset.printed = "yes";
    };
  });
  const panel = await openNextSteps(page);
  await panel.getByRole("button", { name: "Print visit brief" }).click();

  const brief = page.getByTestId("visit-brief");
  await expect(page.locator("body")).toHaveAttribute("data-printed", "yes");
  await expect(brief).toContainText("Visit brief");
  await expect(brief).toContainText("dated 14 Oct 2015");
  await expect(brief).toContainText("Around 28 Oct 2015");
  await expect(brief).toContainText("Results outside the range");
  await expect(brief).toContainText("What does that mean for me?");

  await page.emulateMedia({ media: "print" });
  await expect(brief).toBeVisible();
  await expect(page.getByRole("tab", { name: "Next steps" })).toBeHidden();
});
