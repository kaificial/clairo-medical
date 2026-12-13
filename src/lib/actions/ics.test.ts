import { describe, expect, it } from "vitest";

import { buildCalendar } from "./ics";
import type { ActionItem } from "./types";

const NOW = new Date("2026-03-05T14:30:00Z");

function item(overrides: Partial<ActionItem> = {}): ActionItem {
  return {
    kind: "follow-up",
    action: "Follow-up CT scan",
    quote: "Recommend follow-up CT in 6 to 12 months.",
    page: 2,
    timingText: "6 to 12 months",
    due: { from: "2026-09-03", to: "2027-03-03" },
    drug: null,
    change: null,
    urgent: false,
    source: "rules",
    ...overrides,
  };
}

describe("buildCalendar", () => {
  it("writes an all-day event with a morning reminder", () => {
    const calendar = buildCalendar([item()], {
      reportTitle: "chest-ct.pdf",
      now: NOW,
    });
    const unfolded = calendar.replace(/\r\n /g, "");

    expect(calendar.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(
      true,
    );
    expect(calendar.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(unfolded).toContain("DTSTAMP:20260305T143000Z");
    expect(unfolded).toContain("DTSTART;VALUE=DATE:20260903");
    expect(unfolded).toContain("DTEND;VALUE=DATE:20260904");
    expect(unfolded).toContain("SUMMARY:Follow-up CT scan");
    expect(unfolded).toContain(
      'DESCRIPTION:"Recommend follow-up CT in 6 to 12 months." (page 2 of chest-ct.pdf). Due between 2026-09-03 and 2027-03-03. Check the timing with your care team.',
    );
    expect(unfolded).toContain("TRIGGER:PT9H");
  });

  it("skips items with no due date", () => {
    const calendar = buildCalendar([item({ due: null })], {
      reportTitle: "r.pdf",
      now: NOW,
    });
    expect(calendar).not.toContain("BEGIN:VEVENT");
  });

  it("escapes commas, semicolons and backslashes", () => {
    const calendar = buildCalendar(
      [item({ action: "CT, chest; see note \\ A" })],
      { reportTitle: "r.pdf", now: NOW },
    );
    expect(calendar).toContain("SUMMARY:CT\\, chest\\; see note \\\\ A");
  });

  it("folds long lines at 75 bytes without splitting a character", () => {
    const calendar = buildCalendar(
      [item({ action: "é".repeat(60), quote: "Recommend é".repeat(10) })],
      { reportTitle: "r.pdf", now: NOW },
    );
    const encoder = new TextEncoder();
    for (const line of calendar.split("\r\n")) {
      expect(encoder.encode(line).length).toBeLessThanOrEqual(75);
    }
    expect(calendar.replace(/\r\n /g, "")).toContain(
      `SUMMARY:${"é".repeat(60)}`,
    );
  });
});
