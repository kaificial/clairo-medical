import { vi } from "vitest";

/**
 * Every variable src/env.ts reads. Tests set all of them, blank unless given,
 * so whatever happens to be in the developer's own shell (an AWS profile, a
 * real key) can't change what a test sees. A blank value counts as unset.
 */
const ENV_KEYS = [
  "GOOGLE_GENERATIVE_AI_API_KEY",
  "AI_CHAT_MODEL",
  "AI_EXTRACT_MODEL",
  "AI_EMBEDDING_MODEL",
  "AWS_ROLE_ARN",
  "AWS_PROFILE",
  "BEDROCK_REGION",
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_REST_TOKEN",
  "KV_REST_API_URL",
  "KV_REST_API_TOKEN",
  "DATABASE_URL",
  "BETTER_AUTH_SECRET",
  "BETTER_AUTH_URL",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "GITHUB_CLIENT_ID",
  "GITHUB_CLIENT_SECRET",
  "AUTH_EMAIL_PASSWORD",
  "ADMIN_EMAILS",
  "CRON_SECRET",
  "NEXT_PUBLIC_SENTRY_DSN",
  "VERCEL_ENV",
] as const;

type EnvKey = (typeof ENV_KEYS)[number];

/**
 * The environment is read once, when src/env.ts is first imported. So set it
 * here, then import the module under test afresh with `await import(...)`.
 */
export function useEnv(values: Partial<Record<EnvKey, string>> = {}): void {
  vi.resetModules();
  for (const key of ENV_KEYS) vi.stubEnv(key, values[key] ?? "");
}

/** Accounts switched on, with an in-process database and email sign-in. */
export const ACCOUNTS_ENV = {
  DATABASE_URL: "pglite:memory",
  BETTER_AUTH_SECRET: "route-tests-only-secret-not-used-anywhere-else",
  AUTH_EMAIL_PASSWORD: "1",
} as const;

const SITE = "http://localhost:3000";

export function request(
  path: string,
  {
    method = "POST",
    body,
    origin = SITE,
    headers = {},
  }: {
    method?: string;
    /** An object is sent as JSON; a string is sent as it is. */
    body?: unknown;
    /** null leaves the Origin header off, as a script would. */
    origin?: string | null;
    headers?: Record<string, string>;
  } = {},
): Request {
  return new Request(`${SITE}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      // A real request always carries host. Better Auth needs it to work out
      // the site's address when BETTER_AUTH_URL isn't set.
      host: new URL(SITE).host,
      "x-real-ip": "203.0.113.7",
      ...(origin !== null && { origin }),
      ...headers,
    },
    body:
      body === undefined
        ? undefined
        : typeof body === "string"
          ? body
          : JSON.stringify(body),
  });
}

/** The lines of an NDJSON answer stream, parsed. */
export async function answerEvents(response: Response): Promise<unknown[]> {
  const text = await response.text();
  return text
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as unknown);
}
