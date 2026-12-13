import { beforeAll, describe, expect, it } from "vitest";

import type { LabRow } from "@/lib/labs/types";

import { openDatabase, type Database } from "./connect";
import type { SaveReportInput } from "./inputs";
import {
  deleteAllReports,
  deleteReport,
  exportForUser,
  getReport,
  labHistory,
  listReports,
  openSteps,
  saveReport,
  searchLibrary,
  setStepDone,
} from "./reports";
import {
  account,
  actionItem,
  aiCall,
  chunk,
  labResult,
  report,
  session,
  user,
} from "./schema";
import { cleanUp, recordCall, recordFeedback, usageSummary } from "./usage";

let db: Database;

/** A unit vector pointing along one axis, so similarity is easy to predict. */
function axis(index: number): number[] {
  return Array.from({ length: 384 }, (_, i) => (i === index ? 1 : 0));
}

function alt(value: number, date: string): LabRow {
  return {
    name: "ALT",
    value,
    valueText: String(value),
    comparator: null,
    unit: "IU/L",
    date,
    printedRange: { low: 7, high: 56 },
    printedRangeText: "7-56",
    printedFlag: value > 56 ? "high" : null,
    page: 2,
    source: "table",
  };
}

function input(overrides: Partial<SaveReportInput> = {}): SaveReportInput {
  return {
    title: "Liver panel",
    sourceKey: "source-1",
    pageCount: 3,
    embeddingModel: "minilm-l6",
    labRows: [alt(90, "2026-10-08")],
    chunks: [
      {
        ordinal: 0,
        page: 1,
        endPage: 1,
        heading: "IMPRESSION",
        kind: "prose",
        text: "Liver enzymes remain slightly above normal values.",
        vector: axis(0),
      },
      {
        ordinal: 1,
        page: 2,
        endPage: 2,
        heading: "MEDICATIONS",
        kind: "prose",
        text: "Continue metformin twice daily with meals.",
        vector: axis(1),
      },
    ],
    ...overrides,
  };
}

beforeAll(async () => {
  db = await openDatabase("pglite:memory");
  await db.insert(user).values([
    { id: "alice", name: "Alice", email: "alice@example.com" },
    { id: "bob", name: "Bob", email: "bob@example.com" },
  ]);
}, 60_000);

describe("saved reports", () => {
  it("saves, lists, reads back and deletes a report with everything in it", async () => {
    const { id } = await saveReport(db, "alice", input());

    const [summary] = await listReports(db, "alice");
    expect(summary).toMatchObject({
      id,
      title: "Liver panel",
      labCount: 1,
      passageCount: 2,
    });

    const saved = await getReport(db, "alice", id);
    expect(saved?.labRows).toEqual([alt(90, "2026-10-08")]);
    expect(saved?.passages.map((passage) => passage.heading)).toEqual([
      "IMPRESSION",
      "MEDICATIONS",
    ]);

    expect(await deleteReport(db, "alice", id)).toBe(true);
    expect(await listReports(db, "alice")).toEqual([]);
    expect(await db.select().from(chunk)).toEqual([]);
    expect(await db.select().from(labResult)).toEqual([]);
  });

  it("replaces the earlier copy when the same file is saved again", async () => {
    const first = await saveReport(db, "alice", input());
    const second = await saveReport(
      db,
      "alice",
      input({ title: "Liver panel (again)", labRows: [alt(45, "2026-12-02")] }),
    );

    // The same id, so links to the saved report keep working.
    expect(second.id).toBe(first.id);
    const reports = await listReports(db, "alice");
    expect(reports.map((saved) => saved.title)).toEqual([
      "Liver panel (again)",
    ]);
    // The old contents are gone, not added to.
    const labs = await db.select().from(labResult);
    expect(labs.map((row) => row.value)).toEqual([45]);
    expect(await db.select().from(chunk)).toHaveLength(input().chunks.length);
    await deleteAllReports(db, "alice");
  });

  it("keeps the readings of one test in order across reports", async () => {
    await saveReport(db, "alice", input({ sourceKey: "october" }));
    await saveReport(
      db,
      "alice",
      input({
        sourceKey: "december",
        title: "December",
        labRows: [alt(45, "2026-12-02")],
      }),
    );

    const history = await labHistory(db, "alice", "alt");
    expect(history.map((row) => [row.value, row.reportTitle])).toEqual([
      [90, "Liver panel"],
      [45, "December"],
    ]);
    expect(await labHistory(db, "alice", "glucose")).toEqual([]);
    await deleteAllReports(db, "alice");
  });

  it("finds a passage by keywords and by meaning", async () => {
    await saveReport(db, "alice", input());

    const byWords = await searchLibrary(db, "alice", "liver enzymes", axis(9));
    expect(byWords[0]?.heading).toBe("IMPRESSION");

    // No shared words, but the vector points at the medications passage.
    const byMeaning = await searchLibrary(db, "alice", "pills", axis(1));
    expect(byMeaning[0]?.heading).toBe("MEDICATIONS");
    await deleteAllReports(db, "alice");
  });
});

const followUp = {
  kind: "follow-up" as const,
  action: "Repeat liver tests",
  quote: "Please repeat these tests in 2 weeks' time.",
  page: 2,
  due: { from: "2015-10-28", to: "2015-10-28" },
  urgent: false,
};

describe("saved next steps", () => {
  it("are saved with the report, read back, listed while open, and ticked off", async () => {
    const referral = {
      ...followUp,
      kind: "referral" as const,
      action: "See urology",
      quote: "An outpatient referral to Urology has been requested.",
      due: null,
    };
    const { id } = await saveReport(
      db,
      "alice",
      input({ actions: [followUp, referral] }),
    );

    const saved = await getReport(db, "alice", id);
    expect(saved?.steps.map((step) => step.action)).toEqual([
      "Repeat liver tests",
      "See urology",
    ]);

    // Only dated steps are listed, since they are the ones with a deadline.
    const open = await openSteps(db, "alice");
    expect(open).toEqual([
      expect.objectContaining({
        reportId: id,
        reportTitle: "Liver panel",
        action: "Repeat liver tests",
        due: { from: "2015-10-28", to: "2015-10-28" },
        doneAt: null,
      }),
    ]);

    const [step] = open;
    expect(await setStepDone(db, "alice", step!.id, true)).toBe(true);
    expect(await openSteps(db, "alice")).toEqual([]);
    expect(await setStepDone(db, "alice", step!.id, false)).toBe(true);
    expect(await openSteps(db, "alice")).toHaveLength(1);

    await deleteAllReports(db, "alice");
    expect(await db.select().from(actionItem)).toEqual([]);
  });

  it("are replaced when the same file is saved again, and optional", async () => {
    await saveReport(db, "alice", input({ actions: [followUp] }));
    const { id } = await saveReport(db, "alice", input());

    expect((await getReport(db, "alice", id))?.steps).toEqual([]);
    expect(await openSteps(db, "alice")).toEqual([]);
    await deleteAllReports(db, "alice");
  });
});

describe("one reader can never reach another reader's data", () => {
  it("returns nothing of Alice's to Bob, from every function", async () => {
    const { id } = await saveReport(
      db,
      "alice",
      input({ actions: [followUp] }),
    );
    const [step] = await openSteps(db, "alice");

    expect(await listReports(db, "bob")).toEqual([]);
    expect(await openSteps(db, "bob")).toEqual([]);
    expect(await setStepDone(db, "bob", step!.id, true)).toBe(false);
    expect(await getReport(db, "bob", id)).toBeNull();
    expect(await labHistory(db, "bob")).toEqual([]);
    expect(await searchLibrary(db, "bob", "liver", axis(0))).toEqual([]);
    expect(await deleteReport(db, "bob", id)).toBe(false);
    expect(await deleteAllReports(db, "bob")).toBe(0);
    expect((await exportForUser(db, "bob")).reports).toEqual([]);

    // And Alice's report is still there after all of that.
    expect(await listReports(db, "alice")).toHaveLength(1);
    expect((await openSteps(db, "alice"))[0]?.doneAt).toBeNull();
    await deleteAllReports(db, "alice");
  });

  it("deleting an account removes everything it saved", async () => {
    await db
      .insert(user)
      .values({ id: "carol", name: "Carol", email: "carol@example.com" });
    await saveReport(db, "carol", input());

    const { eq } = await import("drizzle-orm");
    await db.delete(user).where(eq(user.id, "carol"));

    expect(await db.select().from(report)).toEqual([]);
    expect(await db.select().from(chunk)).toEqual([]);
  });
});

describe("data export", () => {
  it("includes the profile, sessions and reports, without vectors", async () => {
    await db.insert(session).values({
      id: "s1",
      token: "t1",
      userId: "alice",
      expiresAt: new Date(Date.now() + 60_000),
    });
    await saveReport(db, "alice", input());

    const exported = await exportForUser(db, "alice");
    expect(exported.profile?.email).toBe("alice@example.com");
    expect(exported.sessions).toHaveLength(1);
    expect(exported.reports[0]?.labRows).toHaveLength(1);
    expect(JSON.stringify(exported)).not.toContain("embedding");
    await deleteAllReports(db, "alice");
  });

  it("includes the reader's usage records, ratings and sign-in methods, and nobody else's", async () => {
    await db.insert(account).values({
      id: "a1",
      accountId: "alice-github",
      providerId: "github",
      userId: "alice",
      accessToken: "gho_secret_token",
      password: "hashed-password",
    });
    const call = {
      route: "chat",
      model: "google/test",
      promptVersion: "chat-2",
      inputTokens: 10,
      outputTokens: 5,
      costMicros: 0,
      latencyMs: 100,
      firstWordMs: null,
      outcome: "ok" as const,
      cached: false,
    };
    const rated = await recordCall(db, { ...call, userId: "alice" });
    await recordFeedback(db, {
      aiCallId: rated,
      rating: "down",
      reason: "unclear",
    });
    await recordCall(db, { ...call, route: "define", userId: "bob" });

    const alice = await exportForUser(db, "alice");
    expect(alice.signIns).toEqual([
      { provider: "github", createdAt: expect.any(Date) },
    ]);
    expect(alice.aiCalls).toEqual([
      expect.objectContaining({
        route: "chat",
        rating: "down",
        ratingReason: "unclear",
      }),
    ]);
    expect(JSON.stringify(alice)).not.toContain("gho_secret_token");
    expect(JSON.stringify(alice)).not.toContain("hashed-password");

    const bob = await exportForUser(db, "bob");
    expect(bob.aiCalls.map((row) => row.route)).toEqual(["define"]);
    expect(bob.signIns).toEqual([]);

    // Later tests count every usage record, so leave none behind.
    await db.delete(aiCall);
    await db.delete(account);
  });
});

describe("usage records", () => {
  it("records calls and feedback and sums them up", async () => {
    const base = {
      route: "chat",
      promptVersion: "chat-2",
      inputTokens: 1000,
      outputTokens: 200,
      latencyMs: 800,
      firstWordMs: 300,
      cached: false,
      userId: null,
    };
    const first = await recordCall(db, {
      ...base,
      model: "google/a",
      costMicros: 150,
      outcome: "ok",
    });
    await recordCall(db, {
      ...base,
      model: "google/a",
      costMicros: 0,
      latencyMs: 2000,
      outcome: "busy",
    });

    expect(
      await recordFeedback(db, {
        aiCallId: first,
        rating: "down",
        reason: "wrong",
      }),
    ).toBe(true);
    expect(
      await recordFeedback(db, { aiCallId: first, rating: "up", reason: null }),
    ).toBe(true);
    expect(
      await recordFeedback(db, {
        aiCallId: "00000000-0000-0000-0000-000000000000",
        rating: "up",
        reason: null,
      }),
    ).toBe(false);

    const summary = await usageSummary(db);
    expect(summary.totals).toMatchObject({ calls: 2, costMicros: 150 });
    expect(summary.perDay[0]).toMatchObject({ calls: 2, failures: 1 });
    expect(summary.perModel[0]).toMatchObject({
      model: "google/a",
      calls: 2,
      firstWordP50: 300,
    });
    expect(summary.perPrompt).toEqual([
      { promptVersion: "chat-2", ratings: 1, upRate: 1 },
    ]);
  });

  it("clears expired sessions and old usage records", async () => {
    await db.insert(session).values({
      id: "old",
      token: "old",
      userId: "bob",
      expiresAt: new Date(Date.now() - 60_000),
    });

    const later = new Date(Date.now() + 91 * 24 * 60 * 60 * 1000);
    const removed = await cleanUp(db, later);
    expect(removed.aiCalls).toBeGreaterThanOrEqual(2);
    expect(removed.sessions).toBeGreaterThanOrEqual(1);
  });
});
