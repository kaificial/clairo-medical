import type { streamText } from "ai";

type Reasoning = Parameters<typeof streamText>[0]["reasoning"];

/** Everything the app asks a language model to do. */
export type AiTask =
  "chat" | "define" | "exact" | "simplify" | "labs" | "actions";

/**
 * A reader watches these answers appear, so they stream, and a model that is
 * slow to start gets dropped for the next one in AI_CHAT_MODEL.
 */
interface StreamedTask {
  kind: "streamed";
  models: "chat";
  /**
   * How long a model gets to start answering before the next one is tried.
   * The fast models start well inside a second; a busy one can sit in the
   * provider's queue for minutes. The last model gets three times as long.
   */
  firstWordMs: number;
  /** A safety cap, roomy enough for a model that thinks before it writes. */
  maxOutputTokens: number;
}

/**
 * Lab results and next steps come back whole, as checked data, from the
 * models in AI_EXTRACT_MODEL.
 */
interface ExtractionTask {
  kind: "extraction";
  models: "extract";
  /** The whole call, per model, before the next one is tried. */
  totalMs: number;
  reasoning?: Reasoning;
}

export type TaskProfile = (StreamedTask | ExtractionTask) & {
  /**
   * Bump whenever the task's instructions change. Cached answers, usage
   * records, reader feedback and the answer eval are all kept per version,
   * so an old prompt and a new one are never mixed up when comparing them.
   */
  version: string;
};

export const TASKS = {
  chat: {
    kind: "streamed",
    models: "chat",
    version: "chat-3",
    firstWordMs: 10_000,
    maxOutputTokens: 2_048,
  },
  define: {
    kind: "streamed",
    models: "chat",
    version: "define-2",
    firstWordMs: 6_000,
    maxOutputTokens: 1_024,
  },
  exact: {
    kind: "streamed",
    models: "chat",
    version: "exact-2",
    firstWordMs: 6_000,
    maxOutputTokens: 1_024,
  },
  simplify: {
    kind: "streamed",
    models: "chat",
    version: "simplify-2",
    firstWordMs: 6_000,
    maxOutputTokens: 1_024,
  },
  // Measured on gemini-3.7-flash, "low" thinks no more than it needs to for
  // copying values out of a table.
  labs: {
    kind: "extraction",
    models: "extract",
    version: "labs-2",
    totalMs: 45_000,
    reasoning: "low",
  },
  actions: {
    kind: "extraction",
    models: "extract",
    version: "actions-2",
    totalMs: 45_000,
    reasoning: "low",
  },
} as const satisfies Record<AiTask, TaskProfile>;

export type StreamedAiTask = {
  [Task in AiTask]: (typeof TASKS)[Task]["kind"] extends "streamed"
    ? Task
    : never;
}[AiTask];
