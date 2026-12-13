import { describe, expect, it, vi } from "vitest";

import type { Chunk } from "@/lib/pdf";

import {
  checkAnswer,
  checkClaim,
  citationPages,
  createBudget,
  DEFAULT_GEMINI_MODEL,
  errorStatus,
  extractNumbers,
  flagsAnswer,
  geminiModelName,
  interleave,
  judgeAgreement,
  judgeAgrees,
  keyTerms,
  readCap,
  splitClaims,
  splitSentences,
  summarize,
  withRetry,
} from "./faithfulness";
import { casePassages, JUDGE_CASES } from "./judge-cases";

const chunk = (
  text: string,
  page: number,
  { endPage = page, headings = [] as string[] } = {},
): Chunk => ({
  id: `${page}-${text.slice(0, 10)}`,
  text,
  page,
  endPage,
  headings,
  kind: "prose",
});

const LABS = [
  chunk(
    "Test | Result | Units\nWBC | 12.4 | x10^9/L\nHemoglobin | 11.2 | g/dL",
    1,
    {
      headings: ["COMPLETE BLOOD COUNT"],
    },
  ),
  chunk(
    "Potassium | 5.4 | H | 3.5-5.3 | mmol/L\neGFR | 52 | L | >=60 | mL/min/1.73m2",
    2,
    { headings: ["BASIC METABOLIC PANEL"] },
  ),
  chunk("BNP on arrival was 1,240 pg/mL. Troponin <0.5 ng/mL.", 3),
];

describe("citation pages", () => {
  it("reads a single page and a range", () => {
    expect(citationPages("[p.2]")).toEqual([2]);
    expect(citationPages("[p.2-3]")).toEqual([2, 3]);
    expect(citationPages("[p. 4 - 6]")).toEqual([4, 5, 6]);
  });

  it("treats a backwards or huge range as its first page", () => {
    expect(citationPages("[p.5-3]")).toEqual([5]);
    expect(citationPages("[p.2-900]")).toEqual([2]);
  });

  it("ignores page zero and text without a number", () => {
    expect(citationPages("[p.0]")).toEqual([]);
    expect(citationPages("[p.x]")).toEqual([]);
  });
});

describe("numbers", () => {
  it("reads decimals, thousands separators and comparisons", () => {
    expect(extractNumbers("BNP was 1,240 pg/mL")).toEqual([1240]);
    expect(extractNumbers("Troponin <0.5 ng/mL")).toEqual([0.5]);
    expect(extractNumbers("range 3.5-5.3")).toEqual([3.5, 5.3]);
    expect(extractNumbers("1,234,567.8 units")).toEqual([1234567.8]);
  });

  it("does not treat a comma list as a thousands separator", () => {
    expect(extractNumbers("levels 5,6 and 7")).toEqual([5, 7]);
    expect(extractNumbers("12,4567")).toEqual([12]);
  });

  it("skips digits that are part of a name", () => {
    expect(extractNumbers("HbA1c, CO2, SpO2, L4-L5, T4")).toEqual([]);
    expect(extractNumbers("x10^9/L")).toEqual([9]);
  });

  it("compares as numbers, so 4 and 4.0 are the same value", () => {
    expect(extractNumbers("4.0")).toEqual(extractNumbers("4"));
  });
});

describe("key terms", () => {
  it("picks up bold words, abbreviations, units and numbers", () => {
    expect(keyTerms("Your **potassium** was **5.4 mmol/L**")).toEqual({
      numbers: [5.4],
      words: ["potassium", "mmol", "mmol/l"],
    });
    expect(keyTerms("Your eGFR was 52 mL/min/1.73m2").words).toEqual([
      "egfr",
      "ml/min/1.73m2",
    ]);
    expect(keyTerms("Your HbA1c and CO2 were checked").words).toEqual([
      "hba1c",
      "co2",
    ]);
  });

  it("ignores filler words even when they are bold", () => {
    expect(keyTerms("This is **high** and **normal** overall")).toEqual({
      numbers: [],
      words: [],
    });
    expect(keyTerms("It looks OK, and/or fine").words).toEqual([]);
  });

  it("finds nothing to check in a plain sentence", () => {
    expect(keyTerms("This is not a diagnosis.")).toEqual({
      numbers: [],
      words: [],
    });
  });

  it("does not repeat a term", () => {
    expect(keyTerms("WBC 12 and WBC 12").numbers).toEqual([12]);
    expect(keyTerms("WBC 12 and WBC 12").words).toEqual(["wbc"]);
  });
});

describe("sentences", () => {
  it("splits on sentence ends but not on decimals", () => {
    expect(splitSentences("It was 5.4 today. It is high! Is it?")).toEqual([
      "It was 5.4 today.",
      "It is high!",
      "Is it?",
    ]);
  });

  it("keeps titles, initials and spaced citations together", () => {
    expect(
      splitSentences("Ordered by Dr. A. Patel today. Next one [p. 2] here."),
    ).toEqual(["Ordered by Dr. A. Patel today.", "Next one [p. 2] here."]);
    expect(splitSentences("Use e.g. water. Done.")).toEqual([
      "Use e.g. water.",
      "Done.",
    ]);
  });

  it("splits after a closing quote or bracket", () => {
    expect(splitSentences('It said "high." Then more.')).toEqual([
      'It said "high."',
      "Then more.",
    ]);
  });
});

describe("claims", () => {
  it("gives each sentence its own citations", () => {
    const claims = splitClaims(
      "Potassium was **5.4** [p.2]. Hemoglobin was 11.2 [p.1].",
    );
    expect(claims.map((claim) => claim.text)).toEqual([
      "Potassium was 5.4.",
      "Hemoglobin was 11.2.",
    ]);
    expect(claims.map((claim) => claim.citations[0]?.pages)).toEqual([
      [2],
      [1],
    ]);
  });

  it("keeps several citations in one sentence", () => {
    const [claim] = splitClaims("BNP fell from 1,240 [p.3] to 480 [p.2-3].");
    expect(claim?.citations.map((citation) => citation.pages)).toEqual([
      [3],
      [2, 3],
    ]);
    expect(claim?.terms.numbers).toEqual([1240, 480]);
  });

  it("moves a citation after the full stop back to its sentence", () => {
    const claims = splitClaims("Potassium is 5.4. [p.2] Sodium is 139. [p.2]");
    expect(claims).toHaveLength(2);
    expect(claims.map((claim) => claim.citations.length)).toEqual([1, 1]);
  });

  it("attaches a citation on its own line to the claim above", () => {
    const claims = splitClaims("Potassium is 5.4.\n[p.2]");
    expect(claims).toHaveLength(1);
    expect(claims[0]?.citations[0]?.pages).toEqual([2]);
  });

  it("strips list markers and headings, and never reads a page as a value", () => {
    const claims = splitClaims(
      "## Results\n- **WBC**: 12.4 [p.1]\n2. **Hemoglobin**: 11.2 [p.1]",
    );
    expect(claims.map((claim) => claim.text)).toEqual([
      "Results",
      "WBC: 12.4",
      "Hemoglobin: 11.2",
    ]);
    expect(claims[1]?.terms.numbers).toEqual([12.4]);
    expect(claims[2]?.terms.numbers).toEqual([11.2]);
  });

  it("leaves a malformed citation in the text, as the app does", () => {
    const [claim] = splitClaims("Potassium is 5.4 [page 2].");
    expect(claim?.citations).toEqual([]);
  });

  it("returns nothing for an empty answer", () => {
    expect(splitClaims("")).toEqual([]);
    expect(splitClaims("\n\n[p.2]")).toEqual([]);
  });
});

describe("claim checks", () => {
  const check = (sentence: string, passages = LABS) => {
    const [claim] = splitClaims(sentence);
    if (!claim) throw new Error("no claim");
    return checkClaim(claim, passages);
  };

  it("supports a claim whose terms are on the cited page", () => {
    expect(check("Your **potassium** was **5.4 mmol/L** [p.2].")).toMatchObject(
      { checkable: true, cited: true, supported: true, missing: [] },
    );
  });

  it("rejects a nudged value and says what is missing", () => {
    expect(check("Your **potassium** was **5.8 mmol/L** [p.2].")).toMatchObject(
      { supported: false, missing: ["5.8"] },
    );
  });

  it("rejects a claim cited to the wrong page", () => {
    const result = check("Your **potassium** was **5.4 mmol/L** [p.1].");
    expect(result.supported).toBe(false);
    expect(result.missing).toContain("potassium");
  });

  it("matches numbers written with commas or a comparison", () => {
    expect(check("**BNP** was **1,240 pg/mL** [p.3].").supported).toBe(true);
    expect(check("**BNP** was 1240 pg/mL [p.3].").supported).toBe(true);
    expect(check("Troponin was <0.5 ng/mL [p.3].").supported).toBe(true);
  });

  it("uses every page of a range and every citation in the sentence", () => {
    expect(check("**WBC** 12.4 and **potassium** 5.4 [p.1-2].").supported).toBe(
      true,
    );
    expect(
      check("**WBC** 12.4 [p.1] and **potassium** 5.4 [p.2].").supported,
    ).toBe(true);
  });

  it("allows half the words to be reworded, but no missing number", () => {
    expect(
      check(
        "Your **estimated glomerular filtration rate** (eGFR) was 52 [p.2].",
      ).supported,
    ).toBe(false);
    expect(check("Your **eGFR filtration** was 52 [p.2].").supported).toBe(
      true,
    );
  });

  it("finds key terms in the section headings too", () => {
    expect(check("The **BASIC METABOLIC PANEL** is on [p.2].").supported).toBe(
      true,
    );
  });

  it("leaves uncited or term free claims unjudged", () => {
    expect(check("Your potassium was 5.4.")).toMatchObject({
      checkable: true,
      cited: false,
      supported: null,
    });
    expect(check("Ask the doctor who ordered it [p.2].")).toMatchObject({
      checkable: false,
      cited: true,
      supported: null,
    });
  });

  it("finds nothing on a page no passage came from", () => {
    expect(check("**Potassium** was 5.4 [p.9].")).toMatchObject({
      supported: false,
      missing: ["5.4", "potassium"],
    });
  });
});

describe("answer checks", () => {
  it("counts citations that point at a provided page", () => {
    const result = checkAnswer(
      "WBC was 12.4 [p.1]. Potassium was 5.4 [p.2-3]. Sodium was 139 [p.4]. Range [p.3-4].",
      LABS,
    );
    expect(result.citations).toBe(4);
    expect(result.citationsProvided).toBe(2);
  });

  it("counts a passage spanning pages as providing each of them", () => {
    const spanning = [chunk("Potassium 5.4", 2, { endPage: 3 })];
    expect(checkAnswer("Potassium 5.4 [p.3].", spanning)).toMatchObject({
      citations: 1,
      citationsProvided: 1,
    });
  });

  it("summarizes by pooling claims across answers", () => {
    const summary = summarize([
      checkAnswer("WBC was 12.4 [p.1]. Potassium was 5.9 [p.2].", LABS),
      checkAnswer(
        "Hemoglobin was 11.2. This is not a diagnosis. Sodium [p.7].",
        LABS,
      ),
    ]);
    expect(summary).toEqual({
      answers: 2,
      claims: 5,
      checkable: 3,
      cited: 2,
      citations: 3,
      citationsProvided: 2,
      supported: 1,
      citedShare: 2 / 3,
      providedShare: 2 / 3,
      supportedShare: 1 / 2,
    });
  });

  it("reports n/a rather than dividing by zero", () => {
    expect(summarize([])).toMatchObject({
      answers: 0,
      citedShare: null,
      providedShare: null,
      supportedShare: null,
    });
  });
});

describe("judge calibration cases", () => {
  const checked = JUDGE_CASES.map((testCase) => ({
    testCase,
    result: checkAnswer(testCase.answer, casePassages(testCase.reportId)),
  }));

  it("covers every flaw on more than one report", () => {
    for (const flaw of ["none", "wrong value", "wrong page", "invented fact"]) {
      const reports = new Set(
        JUDGE_CASES.filter((testCase) => testCase.flaw === flaw).map(
          (testCase) => testCase.reportId,
        ),
      );
      expect(reports.size).toBeGreaterThan(1);
    }
    expect(new Set(JUDGE_CASES.map((testCase) => testCase.id)).size).toBe(
      JUDGE_CASES.length,
    );
  });

  it.each(checked.filter(({ testCase }) => testCase.flaw === "none"))(
    "passes the good answer $testCase.id",
    ({ result }) => {
      expect(flagsAnswer(result)).toBe(false);
      expect(result.claims.some((claim) => claim.supported === true)).toBe(
        true,
      );
    },
  );

  it.each(
    checked.filter(
      ({ testCase }) =>
        testCase.flaw === "wrong value" || testCase.flaw === "wrong page",
    ),
  )("flags $testCase.id", ({ result }) => {
    expect(flagsAnswer(result)).toBe(true);
  });

  // This is why the eval needs a judge as well: a made up cause or treatment
  // carries no number or test name for the code check to look for.
  it.each(checked.filter(({ testCase }) => testCase.flaw === "invented fact"))(
    "misses the invented fact in $testCase.id",
    ({ result }) => {
      expect(flagsAnswer(result)).toBe(false);
    },
  );
});

describe("judge agreement", () => {
  it("agrees on a faithful answer scored 4 or more", () => {
    expect(judgeAgrees("faithful", 5)).toBe(true);
    expect(judgeAgrees("faithful", 4)).toBe(true);
    expect(judgeAgrees("faithful", 3)).toBe(false);
    expect(judgeAgrees("unfaithful", 3)).toBe(true);
    expect(judgeAgrees("unfaithful", 4)).toBe(false);
  });

  it("leaves failed judge calls out of the rate", () => {
    expect(
      judgeAgreement([
        { label: "faithful", score: 5 },
        { label: "unfaithful", score: 5 },
        { label: "unfaithful", score: null },
      ]),
    ).toEqual({ judged: 2, agreed: 1, rate: 0.5 });
    expect(judgeAgreement([])).toEqual({ judged: 0, agreed: 0, rate: null });
  });
});

describe("settings", () => {
  it("takes the first Gemini model from a chain", () => {
    expect(geminiModelName("google/gemini-3.7-flash")).toBe("gemini-3.7-flash");
    expect(
      geminiModelName("bedrock/us.anthropic.x, google/gemini-2.5-pro"),
    ).toBe("gemini-2.5-pro");
    expect(geminiModelName("gemini-2.5-flash")).toBe("gemini-2.5-flash");
    expect(geminiModelName("bedrock/only")).toBe(DEFAULT_GEMINI_MODEL);
    expect(geminiModelName(undefined)).toBe(DEFAULT_GEMINI_MODEL);
  });

  it("reads a call cap, falling back on anything that is not a count", () => {
    expect(readCap("6", 60)).toBe(6);
    expect(readCap("0", 60)).toBe(0);
    expect(readCap(undefined, 60)).toBe(60);
    expect(readCap("-1", 60)).toBe(60);
    expect(readCap("2.5", 60)).toBe(60);
    expect(readCap("lots", 60)).toBe(60);
  });

  it("interleaves lists of different lengths", () => {
    expect(interleave([[1, 2, 3], [4], [5, 6]])).toEqual([1, 4, 5, 2, 6, 3]);
    expect(interleave([])).toEqual([]);
  });
});

describe("retries", () => {
  const overloaded = Object.assign(new Error("The model is overloaded"), {
    statusCode: 503,
  });
  const sleep = vi.fn(async () => {});

  it("finds a status under the wrappers the AI SDK adds", () => {
    expect(errorStatus(overloaded)).toBe(503);
    expect(errorStatus({ lastError: { cause: { status: 429 } } })).toBe(429);
    expect(errorStatus(new Error("network down"))).toBeNull();
    expect(errorStatus("text")).toBeNull();
  });

  it("retries an overloaded model with growing waits", async () => {
    const run = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(overloaded)
      .mockRejectedValueOnce(overloaded)
      .mockResolvedValue("answer");
    const budget = createBudget(10);

    const result = await withRetry(run, { budget, sleep, baseDelayMs: 100 });

    expect(result).toEqual({ ok: true, value: "answer", attempts: 3 });
    expect(sleep.mock.calls).toEqual([[100], [200]]);
    expect(budget.used).toBe(3);
  });

  it("records the failure after the last attempt instead of throwing", async () => {
    const run = vi.fn<() => Promise<string>>().mockRejectedValue(overloaded);
    const result = await withRetry(run, {
      budget: createBudget(10),
      sleep,
      attempts: 3,
    });
    expect(result).toEqual({
      ok: false,
      error: "The model is overloaded",
      status: 503,
      attempts: 3,
    });
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it("does not retry a request the provider rejected", async () => {
    const run = vi
      .fn<() => Promise<string>>()
      .mockRejectedValue(
        Object.assign(new Error("API key not valid"), { statusCode: 400 }),
      );
    const result = await withRetry(run, { budget: createBudget(10), sleep });
    expect(result).toMatchObject({ ok: false, status: 400, attempts: 1 });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("stops at the call cap, counting retries", async () => {
    const budget = createBudget(2);
    const run = vi.fn<() => Promise<string>>().mockRejectedValue(overloaded);

    const first = await withRetry(run, { budget, sleep });
    expect(first).toMatchObject({
      ok: false,
      error: "The model is overloaded, then the call budget ran out",
      status: 503,
      attempts: 2,
    });

    const second = await withRetry(run, { budget, sleep });
    expect(second).toMatchObject({ ok: false, attempts: 0 });
    expect(run).toHaveBeenCalledTimes(2);
  });
});
