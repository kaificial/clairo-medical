import { describe, expect, it } from "vitest";

import { localToday, splitByTiming, timingOf } from "./schedule";

const window = { from: "2026-03-01", to: "2026-03-31" };

describe("timingOf", () => {
  it.each([
    ["2026-02-28", "coming-up"],
    ["2026-03-01", "due-now"],
    ["2026-03-31", "due-now"],
    ["2026-04-01", "overdue"],
  ] as const)("on %s the step is %s", (today, timing) => {
    expect(timingOf(window, today)).toBe(timing);
  });
});

describe("splitByTiming", () => {
  it("puts passed windows in overdue, keeps order, and skips undated steps", () => {
    const steps = [
      { id: "a", due: { from: "2026-01-01", to: "2026-01-15" } },
      { id: "b", due: null },
      { id: "c", due: window },
      { id: "d", due: { from: "2026-02-01", to: "2026-02-02" } },
    ];
    const { overdue, upcoming } = splitByTiming(steps, "2026-03-10");
    expect(overdue.map((step) => step.id)).toEqual(["a", "d"]);
    expect(upcoming.map((step) => step.id)).toEqual(["c"]);
  });
});

describe("localToday", () => {
  it("formats the local date with padding", () => {
    expect(localToday(new Date(2026, 0, 5, 23, 30))).toBe("2026-01-05");
  });
});
