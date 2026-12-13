import "server-only";

import { and, desc, eq, gte, lt, sql } from "drizzle-orm";

import type { FeedbackReason, Rating } from "@/lib/api-contract";

import type { Database } from "./connect";
import { aiCall, feedback, session, verification } from "./schema";

export type CallOutcome = "ok" | "fallback" | "busy" | "error" | "aborted";

export interface CallRecord {
  route: string;
  model: string | null;
  promptVersion: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  costMicros: number | null;
  latencyMs: number;
  /** Null for answers that don't stream, and for ones that never started. */
  firstWordMs: number | null;
  outcome: CallOutcome;
  cached: boolean;
  userId: string | null;
}

export async function recordCall(
  db: Database,
  record: CallRecord,
  id?: string,
): Promise<string> {
  const [row] = await db
    .insert(aiCall)
    .values({ ...record, ...(id && { id }) })
    .returning({ id: aiCall.id });
  if (!row) throw new Error("The call was not recorded.");
  return row.id;
}

/**
 * Writes a placeholder row the moment a call starts, so a reader who rates
 * the answer the instant it appears finds it there. `finishCall` fills it in.
 * A row left "pending" means the request never finished.
 */
export async function startCall(
  db: Database,
  id: string,
  { route, userId }: { route: string; userId: string | null },
): Promise<void> {
  await db.insert(aiCall).values({
    id,
    route,
    userId,
    model: null,
    promptVersion: null,
    inputTokens: null,
    outputTokens: null,
    costMicros: null,
    latencyMs: 0,
    firstWordMs: null,
    outcome: "pending",
    cached: false,
  });
}

/** Fills in the row `startCall` wrote, or writes it now if that failed. */
export async function finishCall(
  db: Database,
  id: string,
  record: CallRecord,
): Promise<void> {
  const updated = await db
    .update(aiCall)
    .set(record)
    .where(eq(aiCall.id, id))
    .returning({ id: aiCall.id });
  if (updated.length === 0) await recordCall(db, record, id);
}

/**
 * One rating per answer. Rating again replaces the earlier one, so changing
 * your mind doesn't count twice. Returns false when the answer is unknown.
 */
export async function recordFeedback(
  db: Database,
  {
    aiCallId,
    rating,
    reason,
  }: { aiCallId: string; rating: Rating; reason: FeedbackReason | null },
): Promise<boolean> {
  const [call] = await db
    .select({ id: aiCall.id })
    .from(aiCall)
    .where(eq(aiCall.id, aiCallId));
  if (!call) return false;

  await db
    .insert(feedback)
    .values({ aiCallId, rating, reason })
    .onConflictDoUpdate({
      target: feedback.aiCallId,
      set: { rating, reason, createdAt: new Date() },
    });
  return true;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** The numbers on /admin. Plain SQL over the two tables, nothing else. */
export async function usageSummary(db: Database, days = 14, now = new Date()) {
  const since = new Date(now.getTime() - days * DAY_MS);

  const [perDay, perModel, perPrompt, totals] = await Promise.all([
    db
      .select({
        day: sql<string>`to_char(date_trunc('day', ${aiCall.createdAt}), 'YYYY-MM-DD')`,
        calls: sql<number>`count(*)`,
        costMicros: sql<number>`coalesce(sum(${aiCall.costMicros}), 0)`,
        failures: sql<number>`count(*) filter (where ${aiCall.outcome} in ('error', 'busy'))`,
        fallbacks: sql<number>`count(*) filter (where ${aiCall.outcome} = 'fallback')`,
        cached: sql<number>`count(*) filter (where ${aiCall.cached})`,
      })
      .from(aiCall)
      .where(gte(aiCall.createdAt, since))
      .groupBy(sql`1`)
      .orderBy(desc(sql`1`)),
    db
      .select({
        model: aiCall.model,
        calls: sql<number>`count(*)`,
        p50: sql<number>`percentile_cont(0.5) within group (order by ${aiCall.latencyMs})`,
        p95: sql<number>`percentile_cont(0.95) within group (order by ${aiCall.latencyMs})`,
        firstWordP50: sql<
          number | null
        >`percentile_cont(0.5) within group (order by ${aiCall.firstWordMs})`,
        firstWordP95: sql<
          number | null
        >`percentile_cont(0.95) within group (order by ${aiCall.firstWordMs})`,
        failureRate: sql<number>`avg(case when ${aiCall.outcome} in ('error', 'busy') then 1.0 else 0.0 end)`,
      })
      .from(aiCall)
      .where(and(gte(aiCall.createdAt, since), eq(aiCall.cached, false)))
      .groupBy(aiCall.model)
      .orderBy(desc(sql`2`)),
    db
      .select({
        promptVersion: aiCall.promptVersion,
        ratings: sql<number>`count(${feedback.id})`,
        up: sql<number>`count(*) filter (where ${feedback.rating} = 'up')`,
      })
      .from(aiCall)
      .innerJoin(feedback, eq(feedback.aiCallId, aiCall.id))
      .where(gte(aiCall.createdAt, since))
      .groupBy(aiCall.promptVersion)
      .orderBy(aiCall.promptVersion),
    db
      .select({
        calls: sql<number>`count(*)`,
        costMicros: sql<number>`coalesce(sum(${aiCall.costMicros}), 0)`,
        users: sql<number>`count(distinct ${aiCall.userId})`,
      })
      .from(aiCall)
      .where(gte(aiCall.createdAt, since)),
  ]);

  const number = (value: unknown) => Number(value ?? 0);
  return {
    days,
    totals: {
      calls: number(totals[0]?.calls),
      costMicros: number(totals[0]?.costMicros),
      users: number(totals[0]?.users),
    },
    perDay: perDay.map((row) => ({
      day: row.day,
      calls: number(row.calls),
      costMicros: number(row.costMicros),
      failures: number(row.failures),
      fallbacks: number(row.fallbacks),
      cached: number(row.cached),
    })),
    perModel: perModel.map((row) => ({
      model: row.model ?? "none",
      calls: number(row.calls),
      p50: Math.round(number(row.p50)),
      p95: Math.round(number(row.p95)),
      firstWordP50:
        row.firstWordP50 == null ? null : Math.round(number(row.firstWordP50)),
      firstWordP95:
        row.firstWordP95 == null ? null : Math.round(number(row.firstWordP95)),
      failureRate: number(row.failureRate),
    })),
    perPrompt: perPrompt.map((row) => ({
      promptVersion: row.promptVersion ?? "none",
      ratings: number(row.ratings),
      upRate:
        number(row.ratings) > 0 ? number(row.up) / number(row.ratings) : 0,
    })),
  };
}

/**
 * The daily tidy up: sessions and sign-in codes that have expired, and usage
 * records past their 90 days.
 */
export async function cleanUp(db: Database, now = new Date()) {
  const cutoff = new Date(now.getTime() - 90 * DAY_MS);
  const [sessions, codes, calls] = await Promise.all([
    db
      .delete(session)
      .where(lt(session.expiresAt, now))
      .returning({ id: session.id }),
    db
      .delete(verification)
      .where(lt(verification.expiresAt, now))
      .returning({ id: verification.id }),
    db
      .delete(aiCall)
      .where(lt(aiCall.createdAt, cutoff))
      .returning({ id: aiCall.id }),
  ]);
  return {
    sessions: sessions.length,
    verifications: codes.length,
    aiCalls: calls.length,
  };
}
