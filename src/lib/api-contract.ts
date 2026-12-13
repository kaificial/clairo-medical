/**
 * Numbers and lists the browser and the server have to agree on. The server
 * refuses anything past these limits, so the browser reads the same values
 * and never sends a request that would be refused. Nothing here may import
 * server code, because both sides use it.
 */

/** The longest question the chat accepts. */
export const MAX_QUESTION_CHARS = 2_000;

/**
 * Earlier messages sent along with a question, which is the last 10 questions
 * and their answers. Older ones are left out so a long chat keeps working.
 * Keep it even, so the history never starts halfway through a turn.
 */
export const MAX_HISTORY_MESSAGES = 20;

/**
 * The longest highlighted text that can be explained. Anything longer is
 * probably someone selecting a paragraph to copy, not a term to define.
 */
export const MAX_TERM_CHARS = 300;

/** Report passages sent with a term to explain. */
export const MAX_DEFINE_PASSAGES = 4;

/**
 * Passages saved per report. A long report has a few hundred; 300 of them
 * with their vectors is about 1.5 MB of JSON.
 */
export const MAX_SAVED_PASSAGES = 300;

/** Next steps kept with a saved report. A real report has a handful. */
export const MAX_SAVED_ACTIONS = 100;

/** Lab results kept with a saved report. A long panel has a few dozen. */
export const MAX_SAVED_LAB_ROWS = 500;

/**
 * The longest text each part of a saved lab result may have. A real one is
 * far shorter, so a longer one is a misread table cell, not a result.
 */
export const MAX_LAB_FIELD_CHARS = {
  name: 200,
  valueText: 60,
  unit: 40,
  date: 40,
  printedRangeText: 60,
} as const;

/** The longest name a saved report can have. */
export const MAX_TITLE_CHARS = 200;

/** The most pages a report may have, so also the highest page number. */
export const MAX_PAGE = 10_000;

/**
 * The longest passage of report text a request may carry. Real passages are
 * about 1,200 characters.
 */
export const MAX_PASSAGE_CHARS = 8_000;

/**
 * The most passages, and characters across them, one request to the embed
 * route may carry. The viewer splits a long report into smaller requests.
 */
export const MAX_EMBED_VALUES = 400;
export const MAX_EMBED_CHARS = 400_000;

/**
 * What the texts sent to the embed route are. Gemini embeds a question and a
 * passage differently when told which is which, and the eval found that ranks
 * the right passage first a little more often.
 */
export const EMBED_TASKS = ["query", "passage"] as const;
export type EmbedTask = (typeof EMBED_TASKS)[number];

/** The longest heading trail a saved passage keeps. */
export const MAX_HEADING_CHARS = 600;

/** Why an answer was rated down. A fixed list, so no free text is stored. */
export const FEEDBACK_REASONS = [
  "wrong",
  "no-citation",
  "unclear",
  "other",
] as const;
export type FeedbackReason = (typeof FEEDBACK_REASONS)[number];

/** A thumbs up or down on one answer. */
export const RATINGS = ["up", "down"] as const;
export type Rating = (typeof RATINGS)[number];
