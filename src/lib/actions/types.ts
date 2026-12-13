export const ACTION_KINDS = [
  "follow-up",
  "referral",
  "medication",
  "return-precaution",
] as const;
export type ActionKind = (typeof ACTION_KINDS)[number];

export const MEDICATION_CHANGES = [
  "start",
  "stop",
  "change",
  "continue",
] as const;
export type MedicationChange = (typeof MEDICATION_CHANGES)[number];

/** A span of calendar days, as ISO dates, both ends included. */
export interface DueWindow {
  from: string;
  to: string;
}

/**
 * One thing the report asks someone to do. Every item carries the sentence it
 * came from, word for word, so the reader can always check it against the
 * page.
 */
export interface ActionItem {
  kind: ActionKind;
  action: string;
  quote: string;
  page: number;
  /** The timing exactly as printed, such as "in 6 to 12 months". */
  timingText: string | null;
  /** Worked out by our code from the timing and the report date, never by a model. */
  due: DueWindow | null;
  drug: string | null;
  change: MedicationChange | null;
  urgent: boolean;
  source: "rules" | "model";
}
