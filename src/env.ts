import { z } from "zod";

const MODEL_ID = String.raw`[\w.-]+\/[\w.:-]+`;

export const modelIdSchema = z
  .string()
  .regex(
    new RegExp(`^${MODEL_ID}$`),
    'Expected a model id of the form "provider/model", such as "google/gemini-3.7-flash". This is not where an API key goes.',
  );

/**
 * One model, or several separated by commas. The first one answers and the
 * rest are backups, tried in order when the one before them fails.
 */
export const modelChainSchema = z
  .string()
  .regex(
    new RegExp(`^${MODEL_ID}(\\s*,\\s*${MODEL_ID})*$`),
    'Expected one or more "provider/model" ids separated by commas, such as "google/gemini-3.7-flash,bedrock/us.anthropic.claude-haiku-4-5-20251001-v1:0". This is not where an API key goes.',
  );

const schema = z
  .object({
    GOOGLE_GENERATIVE_AI_API_KEY: z.string().min(1).optional(),
    // What a reader waits on: chat, explain and simplify. The Lite models
    // start answering in about a second; the full Flash models often sit in
    // a queue for most of a minute on the free tier.
    AI_CHAT_MODEL: modelChainSchema.default(
      "google/gemini-3.5-flash-lite,google/gemini-3.1-flash-lite",
    ),
    // Reading lab results and next steps out of a report, where getting
    // every value right matters more than speed.
    AI_EXTRACT_MODEL: modelChainSchema.default(
      "google/gemini-3.7-flash,google/gemini-3.5-flash-lite",
    ),
    AI_EMBEDDING_MODEL: modelIdSchema.default("google/gemini-embedding-001"),
    // On Vercel: the AWS role the site borrows through Vercel's signed login.
    AWS_ROLE_ARN: z
      .string()
      .regex(
        /^arn:aws[\w-]*:iam::\d{12}:role\/[\w+=,.@/-]+$/,
        "Expected an IAM role ARN, such as arn:aws:iam::123456789012:role/clairo-app-web.",
      )
      .optional(),
    // On a laptop: the AWS CLI profile you signed in with, such as "clairo".
    AWS_PROFILE: z.string().min(1).optional(),
    BEDROCK_REGION: z
      .string()
      .regex(
        /^[a-z]{2}(-[a-z]+)+-\d$/,
        "Expected an AWS region such as us-east-1.",
      )
      .default("us-east-1"),

    // Redis, for rate limits shared by every server instance and a small answer
    // cache. Vercel's Upstash integration may name these KV_REST_API_*.
    UPSTASH_REDIS_REST_URL: z.url().optional(),
    UPSTASH_REDIS_REST_TOKEN: z.string().min(1).optional(),
    KV_REST_API_URL: z.url().optional(),
    KV_REST_API_TOKEN: z.string().min(1).optional(),

    // Postgres, for accounts and saved reports. A postgres:// URL (Neon in
    // production), or pglite:memory / pglite:./some/folder for a database that
    // runs inside the server process on a laptop or in tests.
    DATABASE_URL: z
      .string()
      .regex(
        /^(postgres(ql)?:\/\/|pglite:)/,
        "Expected a postgres:// URL, or pglite:memory or pglite:<folder> for a local database.",
      )
      .optional(),

    // Accounts. Sign-in needs a secret plus at least one way to sign in.
    BETTER_AUTH_SECRET: z
      .string()
      .min(
        32,
        "Expected at least 32 characters. Try `openssl rand -base64 32`.",
      )
      .optional(),
    BETTER_AUTH_URL: z.url().optional(),
    GOOGLE_CLIENT_ID: z.string().min(1).optional(),
    GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
    GITHUB_CLIENT_ID: z.string().min(1).optional(),
    GITHUB_CLIENT_SECRET: z.string().min(1).optional(),
    // Email and password sign-in, for local development and the end to end
    // tests only. Refused on a production deployment.
    AUTH_EMAIL_PASSWORD: z.stringbool().optional(),

    // Who may open /admin: a comma separated list of email addresses.
    ADMIN_EMAILS: z.string().optional(),
    // Vercel sends this with each cron call so nobody else can trigger one.
    CRON_SECRET: z.string().min(16).optional(),
    // Error reports. Without it, errors only go to the server logs.
    NEXT_PUBLIC_SENTRY_DSN: z.url().optional(),
    VERCEL_ENV: z.enum(["production", "preview", "development"]).optional(),
  })
  .superRefine((values, context) => {
    if (values.AUTH_EMAIL_PASSWORD && values.VERCEL_ENV === "production") {
      context.addIssue({
        code: "custom",
        path: ["AUTH_EMAIL_PASSWORD"],
        message:
          "Email and password sign-in is for development and tests. Turn it off in production.",
      });
    }
  });

type Env = z.infer<typeof schema>;

function isSet(flag: string | undefined): boolean {
  const value = flag?.trim().toLowerCase() ?? "";
  return value !== "" && value !== "0" && value !== "false";
}

/**
 * Reads and checks the environment at startup, and during the build through
 * next.config.ts. A blank line such as AI_CHAT_MODEL= in .env.local counts as
 * unset, so it falls back to the default instead of failing.
 */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const values = Object.fromEntries(
    Object.keys(schema.shape).flatMap((key) => {
      const value = source[key]?.trim();
      return value ? [[key, value]] : [];
    }),
  );

  const parsed = schema.safeParse(values);
  if (parsed.success) return parsed.data;

  const message = `Invalid environment variables:\n${z.prettifyError(parsed.error)}`;
  if (!isSet(source.SKIP_ENV_VALIDATION)) throw new Error(message);

  console.warn(
    `[env] SKIP_ENV_VALIDATION is set, continuing anyway.\n${message}`,
  );
  return { ...schema.parse({}), ...values } as Env;
}

const PROVIDERS = ["google", "bedrock"] as const;

export type Provider = (typeof PROVIDERS)[number];

/** Which providers this server has a way to sign in to. */
export type ConfiguredProviders = Partial<Record<Provider, boolean>>;

export interface ModelChoice {
  /** The id as configured, such as "google/gemini-3.7-flash". */
  id: string;
  provider: Provider;
  /** The name that provider's SDK expects, such as "gemini-3.7-flash". */
  name: string;
}

export function configuredProviders(
  env: Pick<
    Env,
    "GOOGLE_GENERATIVE_AI_API_KEY" | "AWS_ROLE_ARN" | "AWS_PROFILE"
  >,
): Record<Provider, boolean> {
  return {
    google: Boolean(env.GOOGLE_GENERATIVE_AI_API_KEY),
    bedrock: Boolean(env.AWS_ROLE_ARN || env.AWS_PROFILE),
  };
}

function isProvider(value: string): value is Provider {
  return (PROVIDERS as readonly string[]).includes(value);
}

/**
 * Splits "google/gemini-3.7-flash" into the provider and the name its SDK
 * expects, as long as the server can sign in to that provider. Anything else
 * returns null, which hides the feature in the UI rather than letting it fail
 * when someone tries it.
 */
export function usableModel(
  modelId: string,
  configured: ConfiguredProviders,
): ModelChoice | null {
  const [provider = "", ...rest] = modelId.split("/");
  const name = rest.join("/");
  if (!name || !isProvider(provider) || !configured[provider]) return null;
  return { id: modelId, provider, name };
}

/**
 * The usable models from a comma separated list, in order. Ones the server
 * can't sign in to are skipped, so the same setting works on a laptop with
 * only a Google key and on Vercel with both providers.
 */
export function usableModels(
  chain: string,
  configured: ConfiguredProviders,
): ModelChoice[] {
  return chain
    .split(",")
    .map((id) => id.trim())
    .flatMap((id) => usableModel(id, configured) ?? []);
}

/** Redis credentials under either naming scheme, or null when unset. */
export function redisCredentials(
  env: Pick<
    Env,
    | "UPSTASH_REDIS_REST_URL"
    | "UPSTASH_REDIS_REST_TOKEN"
    | "KV_REST_API_URL"
    | "KV_REST_API_TOKEN"
  >,
): { url: string; token: string } | null {
  const url = env.UPSTASH_REDIS_REST_URL ?? env.KV_REST_API_URL;
  const token = env.UPSTASH_REDIS_REST_TOKEN ?? env.KV_REST_API_TOKEN;
  return url && token ? { url, token } : null;
}

export interface SignInMethods {
  google: boolean;
  github: boolean;
  emailPassword: boolean;
}

/** The ways a reader can sign in, given which credentials are set. */
export function signInMethods(
  env: Pick<
    Env,
    | "GOOGLE_CLIENT_ID"
    | "GOOGLE_CLIENT_SECRET"
    | "GITHUB_CLIENT_ID"
    | "GITHUB_CLIENT_SECRET"
    | "AUTH_EMAIL_PASSWORD"
  >,
): SignInMethods {
  return {
    google: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
    github: Boolean(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET),
    emailPassword: env.AUTH_EMAIL_PASSWORD === true,
  };
}

/**
 * Accounts need a database, a secret to sign sessions with, and at least one
 * way to sign in. Without all three the site stays exactly as it was: no
 * sign-in button, nothing saved.
 */
export function accountsConfigured(
  env: Pick<Env, "DATABASE_URL" | "BETTER_AUTH_SECRET"> &
    Parameters<typeof signInMethods>[0],
): boolean {
  const methods = signInMethods(env);
  return Boolean(
    env.DATABASE_URL &&
    env.BETTER_AUTH_SECRET &&
    (methods.google || methods.github || methods.emailPassword),
  );
}

export function adminEmails(env: Pick<Env, "ADMIN_EMAILS">): Set<string> {
  return new Set(
    (env.ADMIN_EMAILS ?? "")
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  );
}

export const env = parseEnv(process.env);
