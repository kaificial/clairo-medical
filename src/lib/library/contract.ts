import type { ActionKind, DueWindow } from "@/lib/actions/types";
import type { LabRow } from "@/lib/labs/types";

/*
 * Shapes the account routes send to the browser. The server builds them with
 * real Date objects. A server component prop keeps those as dates, but a JSON
 * response turns them into ISO strings, so each JSON reply has a Wire type.
 */

/** A value as it arrives from Response.json: every Date is now a string. */
export type Wire<T> = { [K in keyof T]: T[K] extends Date ? string : T[K] };

/** One saved report in the account list. */
export interface ReportSummary {
  id: string;
  title: string;
  pageCount: number;
  createdAt: Date;
  labCount: number;
  passageCount: number;
}

/** One saved lab reading, with the report it came from. */
export interface SavedLabRow extends LabRow {
  reportId: string;
  reportTitle: string;
  sourceKey: string;
  savedAt: Date;
}

/** A saved reading as /api/labs/history sends it. */
export type SavedReading = Wire<SavedLabRow>;

/** A next step kept with a saved report. */
export interface SavedStep {
  id: string;
  reportId: string;
  reportTitle: string;
  kind: ActionKind;
  action: string;
  quote: string;
  page: number;
  due: DueWindow | null;
  urgent: boolean;
  doneAt: Date | null;
}

/** A passage found by searching every saved report. */
export interface LibraryHit {
  reportId: string;
  reportTitle: string;
  page: number;
  heading: string;
  text: string;
  score: number;
}
