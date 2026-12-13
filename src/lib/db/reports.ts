import "server-only";

import {
  and,
  asc,
  cosineDistance,
  desc,
  eq,
  isNotNull,
  isNull,
  sql,
} from "drizzle-orm";

import { findAnalyte } from "@/lib/labs/analytes";
import type { LabRow } from "@/lib/labs/types";
import type {
  LibraryHit,
  ReportSummary,
  SavedLabRow,
  SavedStep,
} from "@/lib/library/contract";
import type { Chunk } from "@/lib/pdf";
import { fuseRankings, type RetrievalHit } from "@/lib/retrieval/search";

import type { Database } from "./connect";
import type { SaveReportInput } from "./inputs";
import {
  account,
  actionItem,
  aiCall,
  chunk,
  feedback,
  labResult,
  report,
  session,
  user,
} from "./schema";

/*
 * The only module that reads or writes saved reports. Every function takes the
 * signed-in user's id first and puts it in the WHERE clause, so there is no
 * way to ask for someone else's data. The tests check that for each function.
 */

/**
 * Saving the same file again replaces the earlier copy, all in one
 * transaction, so a reader never sees half of a report.
 */
export async function saveReport(
  db: Database,
  userId: string,
  input: SaveReportInput,
): Promise<{ id: string }> {
  return db.transaction(async (tx) => {
    // Saving the same file again updates the report in place, so its id, and
    // any link to it, stays the same. Its contents are replaced below.
    const [saved] = await tx
      .insert(report)
      .values({
        userId,
        title: input.title,
        sourceKey: input.sourceKey,
        pageCount: input.pageCount,
        embeddingModel: input.embeddingModel,
      })
      .onConflictDoUpdate({
        target: [report.userId, report.sourceKey],
        set: {
          title: input.title,
          pageCount: input.pageCount,
          embeddingModel: input.embeddingModel,
          createdAt: sql`now()`,
        },
      })
      .returning({ id: report.id });
    if (!saved) throw new Error("The report was not saved.");

    await tx.delete(labResult).where(eq(labResult.reportId, saved.id));
    await tx.delete(actionItem).where(eq(actionItem.reportId, saved.id));
    await tx.delete(chunk).where(eq(chunk.reportId, saved.id));

    if (input.labRows.length > 0) {
      await tx.insert(labResult).values(
        input.labRows.map((row) => ({
          reportId: saved.id,
          userId,
          analyteKey: findAnalyte(row.name)?.key ?? null,
          name: row.name,
          value: row.value,
          valueText: row.valueText,
          comparator: row.comparator,
          unit: row.unit,
          observedOn: row.date,
          rangeLow: row.printedRange?.low ?? null,
          rangeHigh: row.printedRange?.high ?? null,
          rangeText: row.printedRangeText,
          flag: row.printedFlag,
          page: row.page,
          source: row.source,
        })),
      );
    }

    const actions = input.actions ?? [];
    if (actions.length > 0) {
      await tx.insert(actionItem).values(
        actions.map((item) => ({
          reportId: saved.id,
          userId,
          kind: item.kind,
          action: item.action,
          quote: item.quote,
          page: item.page,
          dueFrom: item.due?.from ?? null,
          dueTo: item.due?.to ?? null,
          urgent: item.urgent ?? false,
        })),
      );
    }

    if (input.chunks.length > 0) {
      await tx.insert(chunk).values(
        input.chunks.map((passage) => ({
          reportId: saved.id,
          userId,
          ordinal: passage.ordinal,
          page: passage.page,
          endPage: passage.endPage,
          heading: passage.heading,
          kind: passage.kind,
          text: passage.text,
          embedding: passage.vector,
        })),
      );
    }

    return saved;
  });
}

export async function listReports(
  db: Database,
  userId: string,
): Promise<ReportSummary[]> {
  const rows = await db
    .select({
      id: report.id,
      title: report.title,
      pageCount: report.pageCount,
      createdAt: report.createdAt,
      labCount: sql<number>`(select count(*) from "lab_result" where "lab_result"."report_id" = "report"."id")`,
      passageCount: sql<number>`(select count(*) from "chunk" where "chunk"."report_id" = "report"."id")`,
    })
    .from(report)
    .where(eq(report.userId, userId))
    .orderBy(desc(report.createdAt));

  return rows.map((row) => ({
    ...row,
    labCount: Number(row.labCount),
    passageCount: Number(row.passageCount),
  }));
}

function toLabRow(row: typeof labResult.$inferSelect): LabRow {
  const hasRange = row.rangeLow !== null || row.rangeHigh !== null;
  return {
    name: row.name,
    value: row.value,
    valueText: row.valueText,
    comparator: row.comparator as LabRow["comparator"],
    unit: row.unit,
    date: row.observedOn,
    printedRange: hasRange
      ? {
          ...(row.rangeLow !== null && { low: row.rangeLow }),
          ...(row.rangeHigh !== null && { high: row.rangeHigh }),
        }
      : null,
    printedRangeText: row.rangeText,
    printedFlag: row.flag as LabRow["printedFlag"],
    page: row.page,
    source: row.source as LabRow["source"],
  };
}

/** One saved report with its lab rows and passages, or null if not theirs. */
export async function getReport(db: Database, userId: string, id: string) {
  const [found] = await db
    .select()
    .from(report)
    .where(and(eq(report.userId, userId), eq(report.id, id)));
  if (!found) return null;

  const [labs, passages, steps] = await Promise.all([
    db
      .select()
      .from(labResult)
      .where(and(eq(labResult.userId, userId), eq(labResult.reportId, id)))
      .orderBy(asc(labResult.page)),
    db
      .select({
        ordinal: chunk.ordinal,
        page: chunk.page,
        heading: chunk.heading,
        text: chunk.text,
      })
      .from(chunk)
      .where(and(eq(chunk.userId, userId), eq(chunk.reportId, id)))
      .orderBy(asc(chunk.ordinal)),
    db
      .select(STEP_COLUMNS)
      .from(actionItem)
      .where(and(eq(actionItem.userId, userId), eq(actionItem.reportId, id)))
      .orderBy(asc(actionItem.page)),
  ]);

  return {
    id: found.id,
    title: found.title,
    pageCount: found.pageCount,
    createdAt: found.createdAt,
    labRows: labs.map(toLabRow),
    passages,
    steps: steps.map((row) => toSavedStep(row, found.title)),
  };
}

const STEP_COLUMNS = {
  id: actionItem.id,
  reportId: actionItem.reportId,
  kind: actionItem.kind,
  action: actionItem.action,
  quote: actionItem.quote,
  page: actionItem.page,
  dueFrom: actionItem.dueFrom,
  dueTo: actionItem.dueTo,
  urgent: actionItem.urgent,
  doneAt: actionItem.doneAt,
};

function toSavedStep(
  row: Omit<SavedStep, "due" | "kind" | "reportTitle"> & {
    kind: string;
    dueFrom: string | null;
    dueTo: string | null;
  },
  reportTitle: string,
): SavedStep {
  const { dueFrom, dueTo, kind, ...rest } = row;
  return {
    ...rest,
    kind: kind as SavedStep["kind"],
    reportTitle,
    due: dueFrom && dueTo ? { from: dueFrom, to: dueTo } : null,
  };
}

/**
 * Every dated step not yet ticked off, across all saved reports, soonest
 * first. Whether each one is overdue is worked out by the caller against
 * today, so this stays a plain read.
 */
export async function openSteps(
  db: Database,
  userId: string,
): Promise<SavedStep[]> {
  const rows = await db
    .select({ ...STEP_COLUMNS, reportTitle: report.title })
    .from(actionItem)
    .innerJoin(report, eq(report.id, actionItem.reportId))
    .where(
      and(
        eq(actionItem.userId, userId),
        isNull(actionItem.doneAt),
        isNotNull(actionItem.dueFrom),
      ),
    )
    .orderBy(asc(actionItem.dueFrom), asc(actionItem.page));
  return rows.map(({ reportTitle, ...row }) => toSavedStep(row, reportTitle));
}

/** Ticks a step off, or back on. False if it isn't the reader's. */
export async function setStepDone(
  db: Database,
  userId: string,
  id: string,
  done: boolean,
): Promise<boolean> {
  const updated = await db
    .update(actionItem)
    .set({ doneAt: done ? new Date() : null })
    .where(and(eq(actionItem.userId, userId), eq(actionItem.id, id)))
    .returning({ id: actionItem.id });
  return updated.length > 0;
}

export async function deleteReport(
  db: Database,
  userId: string,
  id: string,
): Promise<boolean> {
  const deleted = await db
    .delete(report)
    .where(and(eq(report.userId, userId), eq(report.id, id)))
    .returning({ id: report.id });
  return deleted.length > 0;
}

export async function deleteAllReports(
  db: Database,
  userId: string,
): Promise<number> {
  const deleted = await db
    .delete(report)
    .where(eq(report.userId, userId))
    .returning({ id: report.id });
  return deleted.length;
}

/**
 * Every saved reading of one test (or of every test), oldest report first,
 * for drawing trends across reports.
 */
export async function labHistory(
  db: Database,
  userId: string,
  analyteKey?: string,
): Promise<SavedLabRow[]> {
  const rows = await db
    .select({
      lab: labResult,
      reportTitle: report.title,
      sourceKey: report.sourceKey,
      savedAt: report.createdAt,
    })
    .from(labResult)
    .innerJoin(report, eq(report.id, labResult.reportId))
    .where(
      and(
        eq(labResult.userId, userId),
        analyteKey ? eq(labResult.analyteKey, analyteKey) : undefined,
      ),
    )
    .orderBy(asc(report.createdAt), asc(labResult.page));

  return rows.map(({ lab, reportTitle, sourceKey, savedAt }) => ({
    ...toLabRow(lab),
    reportId: lab.reportId,
    reportTitle,
    sourceKey,
    savedAt,
  }));
}

/**
 * Hybrid search across all of a reader's saved reports: Postgres full-text
 * search and pgvector similarity, combined with the same reciprocal rank
 * fusion the browser uses for a single report.
 */
export async function searchLibrary(
  db: Database,
  userId: string,
  query: string,
  vector: number[],
  limit = 8,
): Promise<LibraryHit[]> {
  const pool = Math.max(limit * 2, 10);
  const columns = {
    id: chunk.id,
    reportId: chunk.reportId,
    reportTitle: report.title,
    page: chunk.page,
    endPage: chunk.endPage,
    heading: chunk.heading,
    kind: chunk.kind,
    text: chunk.text,
  };
  const terms = sql`websearch_to_tsquery('english', ${query})`;

  const [keyword, semantic] = await Promise.all([
    db
      .select(columns)
      .from(chunk)
      .innerJoin(report, eq(report.id, chunk.reportId))
      .where(
        and(eq(chunk.userId, userId), sql`${chunk.searchText} @@ ${terms}`),
      )
      .orderBy(desc(sql`ts_rank(${chunk.searchText}, ${terms})`), asc(chunk.id))
      .limit(pool),
    db
      .select(columns)
      .from(chunk)
      .innerJoin(report, eq(report.id, chunk.reportId))
      .where(eq(chunk.userId, userId))
      .orderBy(cosineDistance(chunk.embedding, vector), asc(chunk.id))
      .limit(pool),
  ]);

  type Row = (typeof keyword)[number];
  const byId = new Map<string, Row>();
  const toHits = (rows: Row[]): RetrievalHit[] =>
    rows.map((row) => {
      byId.set(row.id, row);
      const asChunk: Chunk = {
        id: row.id,
        text: row.text,
        page: row.page,
        endPage: row.endPage,
        headings: row.heading ? [row.heading] : [],
        kind: row.kind === "table" ? "table" : "prose",
      };
      return { chunk: asChunk, score: 0 };
    });

  return fuseRankings([toHits(keyword), toHits(semantic)], limit).flatMap(
    (hit) => {
      const row = byId.get(hit.chunk.id);
      return row
        ? [
            {
              reportId: row.reportId,
              reportTitle: row.reportTitle,
              page: row.page,
              heading: row.heading,
              text: row.text,
              score: hit.score,
            },
          ]
        : [];
    },
  );
}

/**
 * Everything we hold about one reader, for "Download my data". Vectors are
 * left out: they are numbers derived from the passages, which are included.
 */
export async function exportForUser(db: Database, userId: string) {
  const [profile] = await db
    .select({
      name: user.name,
      email: user.email,
      createdAt: user.createdAt,
    })
    .from(user)
    .where(eq(user.id, userId));

  const sessions = await db
    .select({
      createdAt: session.createdAt,
      expiresAt: session.expiresAt,
      ipAddress: session.ipAddress,
      userAgent: session.userAgent,
    })
    .from(session)
    .where(eq(session.userId, userId));

  // Which sign-in methods are linked, never their tokens or password hash.
  const signIns = await db
    .select({ provider: account.providerId, createdAt: account.createdAt })
    .from(account)
    .where(eq(account.userId, userId));

  // The usage ledger holds no questions or answers, but rows are tied to the
  // reader, so they are theirs to see.
  const aiCalls = await db
    .select({
      createdAt: aiCall.createdAt,
      route: aiCall.route,
      model: aiCall.model,
      promptVersion: aiCall.promptVersion,
      inputTokens: aiCall.inputTokens,
      outputTokens: aiCall.outputTokens,
      outcome: aiCall.outcome,
      cached: aiCall.cached,
      rating: feedback.rating,
      ratingReason: feedback.reason,
    })
    .from(aiCall)
    .leftJoin(feedback, eq(feedback.aiCallId, aiCall.id))
    .where(eq(aiCall.userId, userId))
    .orderBy(asc(aiCall.createdAt));

  const summaries = await listReports(db, userId);
  const reports = await Promise.all(
    summaries.map((summary) => getReport(db, userId, summary.id)),
  );

  return {
    exportedAt: new Date().toISOString(),
    profile: profile ?? null,
    signIns,
    sessions,
    reports: reports.filter((saved) => saved !== null),
    aiCalls,
  };
}
