import "server-only";

import { Redis } from "@upstash/redis";

import { env, redisCredentials } from "@/env";

const credentials = redisCredentials(env);

/**
 * Upstash talks HTTP, so there is no connection to hold open between requests
 * and nothing is billed while the site is idle. Null when Redis isn't
 * configured, which is the case on a laptop, in CI and in the e2e tests.
 */
export const redis: Redis | null = credentials
  ? new Redis({ ...credentials, enableTelemetry: false })
  : null;
