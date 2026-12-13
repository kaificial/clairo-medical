import { describe, expect, it } from "vitest";

import { dueWindow, parseInterval } from "./interval";

describe("parseInterval", () => {
  it.each([
    [
      "Recommend follow-up CT in 6 to 12 months.",
      "6 to 12 months",
      6,
      12,
      "month",
    ],
    ["Repeat ultrasound in 6-12 mo.", "6-12 mo", 6, 12, "month"],
    ["Follow up in 3 weeks with your doctor.", "3 weeks", 3, 3, "week"],
    ["Recheck labs within one year.", "one year", 1, 1, "year"],
    ["A 12-month follow-up MRI is advised.", "12-month", 12, 12, "month"],
    ["Return in 2 or 3 days if not better.", "2 or 3 days", 2, 3, "day"],
  ])("reads %j", (sentence, text, low, high, unit) => {
    expect(parseInterval(sentence)).toEqual({
      text,
      shortest: { amount: low, unit },
      longest: { amount: high, unit },
    });
  });

  it("reads yearly screening words", () => {
    expect(parseInterval("Continue annual mammography.")).toEqual({
      text: "annual",
      shortest: { amount: 1, unit: "year" },
      longest: { amount: 1, unit: "year" },
    });
  });

  it.each([
    "Take amoxicillin for 7 days.",
    "Amoxicillin x7 days.",
    "Symptoms began 3 days ago.",
    "This 65-year-old patient presents with cough.",
    "Pain over the past 2 weeks.",
    "Clinical correlation is recommended.",
  ])("finds no timing in %j", (sentence) => {
    expect(parseInterval(sentence)).toBeNull();
  });

  it("skips a duration and keeps the follow-up timing after it", () => {
    expect(
      parseInterval("Treated for 5 days; repeat chest x-ray in 6 weeks.")?.text,
    ).toBe("6 weeks");
  });
});

describe("dueWindow", () => {
  it("counts a range from the report date", () => {
    const interval = parseInterval("in 6 to 12 months")!;
    expect(dueWindow("2026-03-03", interval)).toEqual({
      from: "2026-09-03",
      to: "2027-03-03",
    });
  });

  it("counts weeks and days", () => {
    expect(dueWindow("2026-12-28", parseInterval("in 1 week")!)).toEqual({
      from: "2027-01-04",
      to: "2027-01-04",
    });
  });

  it("lands on the last day of a shorter month", () => {
    expect(dueWindow("2026-01-31", parseInterval("in 1 month")!)).toEqual({
      from: "2026-02-28",
      to: "2026-02-28",
    });
  });
});
