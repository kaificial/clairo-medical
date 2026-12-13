import { z } from "zod";

import { ACTION_KINDS } from "@/lib/actions/types";
import {
  MAX_HEADING_CHARS,
  MAX_LAB_FIELD_CHARS,
  MAX_PAGE,
  MAX_PASSAGE_CHARS,
  MAX_SAVED_ACTIONS,
  MAX_SAVED_LAB_ROWS,
  MAX_SAVED_PASSAGES,
  MAX_TITLE_CHARS,
} from "@/lib/api-contract";

import { EMBEDDING_DIMENSIONS } from "./schema";

const finite = z.number().refine(Number.isFinite, "Expected a finite number.");

const rangeSchema = z.object({
  low: finite.optional(),
  high: finite.optional(),
});

const labRowSchema = z.object({
  name: z.string().min(1).max(MAX_LAB_FIELD_CHARS.name),
  value: finite,
  valueText: z.string().max(MAX_LAB_FIELD_CHARS.valueText),
  comparator: z.enum(["<", ">", "<=", ">="]).nullable(),
  unit: z.string().max(MAX_LAB_FIELD_CHARS.unit).nullable(),
  date: z.string().max(MAX_LAB_FIELD_CHARS.date).nullable(),
  printedRange: rangeSchema.nullable(),
  printedRangeText: z
    .string()
    .max(MAX_LAB_FIELD_CHARS.printedRangeText)
    .nullable(),
  printedFlag: z.enum(["low", "high", "abnormal"]).nullable(),
  page: z.number().int().positive().max(MAX_PAGE),
  source: z.enum(["table", "model"]),
});

const savedActionSchema = z
  .object({
    kind: z.enum(ACTION_KINDS),
    action: z.string().trim().min(1).max(MAX_PASSAGE_CHARS),
    quote: z.string().trim().min(1).max(MAX_PASSAGE_CHARS),
    page: z.number().int().positive().max(MAX_PAGE),
    due: z.object({ from: z.iso.date(), to: z.iso.date() }).nullable(),
    urgent: z.boolean(),
  })
  .refine((item) => !item.due || item.due.from <= item.due.to, {
    message: "A due window must not end before it starts.",
    path: ["due"],
  });

/**
 * MAX_SAVED_PASSAGES passages with their vectors is about 1.5 MB of JSON, well
 * inside this cap and Vercel's 4.5 MB body limit.
 */
export const MAX_SAVE_BYTES = 3_000_000;

export const saveReportSchema = z.object({
  title: z.string().trim().min(1).max(MAX_TITLE_CHARS),
  sourceKey: z.string().regex(/^[a-f0-9]{64}$/, "Expected a SHA-256 hash."),
  pageCount: z.number().int().positive().max(MAX_PAGE),
  embeddingModel: z.string().min(1).max(100),
  labRows: z.array(labRowSchema).max(MAX_SAVED_LAB_ROWS),
  // Optional, so a browser still running the last version can still save.
  actions: z.array(savedActionSchema).max(MAX_SAVED_ACTIONS).default([]),
  chunks: z
    .array(
      z.object({
        ordinal: z.number().int().nonnegative(),
        page: z.number().int().positive().max(MAX_PAGE),
        endPage: z.number().int().positive().max(MAX_PAGE),
        heading: z.string().max(MAX_HEADING_CHARS),
        kind: z.enum(["prose", "table"]),
        text: z.string().min(1).max(MAX_PASSAGE_CHARS),
        vector: z.array(finite).length(EMBEDDING_DIMENSIONS),
      }),
    )
    .max(MAX_SAVED_PASSAGES),
});

/**
 * What the browser sends to save a report, and what saveReport stores. Next
 * steps may be left out, by a browser running an older version.
 */
export type SaveReportInput = z.input<typeof saveReportSchema>;

export const stepDoneSchema = z.object({ done: z.boolean() });

export const librarySearchSchema = z.object({
  query: z.string().trim().min(1).max(500),
  vector: z.array(finite).length(EMBEDDING_DIMENSIONS),
});
