import { describe, expect, it } from "vitest";

import type { Chunk } from "@/lib/pdf";

import {
  actionKindOf,
  isInstruction,
  actionPassages,
  isUrgent,
  reportDate,
  rulesOnlyActions,
  sentences,
} from "./cues";

function chunk(id: string, text: string, page = 1): Chunk {
  return { id, text, page, endPage: page, headings: [], kind: "prose" };
}

const CT_REPORT = [
  chunk(
    "p1#1",
    "CT CHEST WITHOUT CONTRAST. Exam date: 03-Mar-2026. Patient: Doe, Jane.",
  ),
  chunk(
    "p1#2",
    "FINDINGS: A 7 mm solid nodule in the right upper lobe. No effusion.",
  ),
  chunk(
    "p2#1",
    "IMPRESSION: 1. Indeterminate 7 mm nodule. Recommend follow-up CT in 6 to 12 months. 2. Consider referral to pulmonology.",
    2,
  ),
];

describe("sentences", () => {
  it("splits on sentence ends and line breaks", () => {
    expect(sentences("One here. Two there!\nThree")).toEqual([
      "One here.",
      "Two there!",
      "Three",
    ]);
  });

  it("does not end a sentence at a title like Dr.", () => {
    expect(sentences("Called to Dr. Lee at 09:14. Done.")).toEqual([
      "Called to Dr. Lee at 09:14.",
      "Done.",
    ]);
  });
});

describe("actionKindOf", () => {
  it.each([
    ["Recommend follow-up CT in 6 months.", "follow-up"],
    ["Repeat CBC next week.", "follow-up"],
    ["Referral to cardiology placed.", "referral"],
    ["Please see a dermatologist.", "referral"],
    ["Return to the ER if chest pain worsens.", "return-precaution"],
    ["Call 911 for trouble breathing.", "return-precaution"],
    ["Go to the nearest emergency department now.", "return-precaution"],
    ["Arrangements and referrals listed as scheduled.", null],
    [
      "Should these symptoms return please contact your family doctor urgently.",
      "return-precaution",
    ],
    ["Stop lisinopril.", "medication"],
    ["Start losartan 50 mg daily.", "medication"],
    ["The liver is normal in size.", null],
    ["No follow-up imaging is needed.", null],
    ["Clinical correlation is recommended.", null],
  ])("classifies %j", (sentence, kind) => {
    expect(actionKindOf(sentence)).toBe(kind);
  });
});

describe("isUrgent", () => {
  it("spots urgent wording and leaves calm wording alone", () => {
    expect(isUrgent("Critical value called to Dr. Patel.")).toBe(true);
    expect(isUrgent("Go to the nearest emergency room.")).toBe(true);
    expect(isUrgent("Routine follow-up in one year.")).toBe(false);
    expect(
      isUrgent("Return to the emergency department if the pain gets worse."),
    ).toBe(false);
  });
});

describe("actionPassages", () => {
  it("keeps only passages that ask for something, in reading order", () => {
    expect(actionPassages(CT_REPORT).map((passage) => passage.id)).toEqual([
      "p2#1",
    ]);
  });

  it("keeps the strongest passages when there are too many", () => {
    const passages = [
      chunk("a", "Recommend repeat CT."),
      chunk("b", "Normal study."),
      chunk("c", "Repeat labs. Referral to nephrology. Follow up in 2 weeks."),
    ];
    expect(actionPassages(passages, 1).map((passage) => passage.id)).toEqual([
      "c",
    ]);
  });
});

describe("reportDate", () => {
  it("prefers a labelled date on the first page", () => {
    expect(
      reportDate([chunk("x", "DOB: 12 Apr 1968. Exam date: 03-Mar-2026.")]),
    ).toBe("2026-03-03");
  });

  it("prefers the discharge date over the admission date", () => {
    expect(
      reportDate([
        chunk(
          "x",
          "Admission Date: 08-Oct-2015 Discharge Date: 14-Oct-2015 Diagnosis: Pyelonephritis",
        ),
      ]),
    ).toBe("2015-10-14");
  });

  it("falls back to the first readable date", () => {
    expect(reportDate([chunk("x", "Seen on March 4, 2026 in clinic.")])).toBe(
      "2026-03-04",
    );
  });

  it("gives up on dates it cannot read for certain", () => {
    expect(reportDate([chunk("x", "Seen 03/04/2026.")])).toBeNull();
  });
});

describe("rulesOnlyActions", () => {
  it("lists follow-ups and referrals with a due window and their page", () => {
    expect(rulesOnlyActions(CT_REPORT)).toEqual([
      {
        kind: "follow-up",
        action: "Recommend follow-up CT in 6 to 12 months.",
        quote: "Recommend follow-up CT in 6 to 12 months.",
        page: 2,
        timingText: "6 to 12 months",
        due: { from: "2026-09-03", to: "2027-03-03" },
        drug: null,
        change: null,
        urgent: false,
        source: "rules",
      },
      {
        kind: "referral",
        action: "Consider referral to pulmonology.",
        quote: "Consider referral to pulmonology.",
        page: 2,
        timingText: null,
        due: null,
        drug: null,
        change: null,
        urgent: false,
        source: "rules",
      },
    ]);
  });

  it("leaves medication changes to the model", () => {
    expect(
      rulesOnlyActions([chunk("m", "Stop lisinopril. Start losartan.")]),
    ).toEqual([]);
  });

  it("lists a repeated sentence once", () => {
    const repeated = [
      chunk("a", "Repeat CBC in 1 week."),
      chunk("b", "Repeat CBC in 1 week.", 2),
    ];
    expect(rulesOnlyActions(repeated)).toHaveLength(1);
  });
});

describe("isInstruction", () => {
  it.each([
    "Referrals and Appointments:",
    "Follow-Up Plan Recommended for Receiving Providers: 1.",
    "Copies to be sent to: Follow-up 1.",
    `Medications at Discharge: ${"Ramipril 10mg po daily ".repeat(12)}`,
  ])("rejects %s", (sentence) => {
    expect(isInstruction(sentence)).toBe(false);
  });

  it.each([
    "Please repeat his AST and ALT at that time to ensure that they have normalized.",
    "Recommend follow-up: CT chest in 6 months.",
    "An outpatient referral to Urology has been requested by our team.",
  ])("keeps %s", (sentence) => {
    expect(isInstruction(sentence)).toBe(true);
  });
});
