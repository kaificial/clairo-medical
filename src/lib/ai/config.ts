import "server-only";

import {
  configuredProviders,
  env,
  usableModel,
  usableModels,
  type ModelChoice,
} from "@/env";

import { TASKS, type AiTask } from "./tasks";

/**
 * Which AI models this server can reach. Kept apart from the AI server itself
 * so pages can ask without loading auth, the database and Redis.
 */
const configured = configuredProviders(env);
const chat = usableModels(env.AI_CHAT_MODEL, configured);
const extract = usableModels(env.AI_EXTRACT_MODEL, configured);

/**
 * Extraction falls back to the chat models, so a site set up with only one
 * provider still reads lab results.
 */
const CHOICES: Record<"chat" | "extract", ModelChoice[]> = {
  chat,
  extract: extract.length > 0 ? extract : chat,
};

/** The models for a task, in the order to try them. */
export function modelChoicesFor(task: AiTask): readonly ModelChoice[] {
  return CHOICES[TASKS[task].models];
}

/** Identifies a task's models, for cache keys. */
export function modelIdsFor(task: AiTask): string {
  return modelChoicesFor(task)
    .map((choice) => choice.id)
    .join(",");
}

// Only Google embeddings are wired up, so a Bedrock login doesn't count here.
export const embeddingChoice = usableModel(env.AI_EMBEDDING_MODEL, {
  google: configured.google,
});

/**
 * Whether at least one chat model can be reached. Chat, explain and AI lab
 * extraction all depend on it.
 */
export const chatEnabled = chat.length > 0;
/**
 * Whether the embedding model can be reached too. Only cloud semantic search
 * needs that.
 */
export const embeddingsEnabled = embeddingChoice !== null;

/**
 * The cloud embedding model, or null without one. The viewer keys stored
 * vectors by it, so changing the model never compares old vectors with new.
 */
export const embeddingModelId = embeddingChoice?.id ?? null;
