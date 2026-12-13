import { sql } from "drizzle-orm";
import {
  boolean,
  customType,
  date,
  doublePrecision,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  vector,
} from "drizzle-orm/pg-core";

/** The on-device model (MiniLM L6) makes 384 numbers per passage. */
export const EMBEDDING_DIMENSIONS = 384;

const createdAt = () =>
  timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

// Better Auth's tables. The field names are the ones it expects.

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (table) => [index("session_user_idx").on(table.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", {
      withTimezone: true,
    }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", {
      withTimezone: true,
    }),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("account_user_idx").on(table.userId)],
);

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("verification_identifier_idx").on(table.identifier)],
);

// Clairo's own tables. Every row carries user_id, and every query filters on
// it, so one reader can never be served another reader's data.

export const report = pgTable(
  "report",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    /**
     * A hash of the id the viewer gives each file, so saving the same file
     * again replaces the earlier copy instead of adding a second one.
     */
    sourceKey: text("source_key").notNull(),
    pageCount: integer("page_count").notNull(),
    embeddingModel: text("embedding_model").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("report_user_source_idx").on(table.userId, table.sourceKey),
  ],
);

/**
 * A lab row as the report printed it. Status is worked out again in the
 * browser by the same code that reads the PDF, so a saved report can never
 * disagree with a freshly opened one.
 */
export const labResult = pgTable(
  "lab_result",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reportId: uuid("report_id")
      .notNull()
      .references(() => report.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    analyteKey: text("analyte_key"),
    name: text("name").notNull(),
    value: doublePrecision("value").notNull(),
    valueText: text("value_text").notNull(),
    comparator: text("comparator"),
    unit: text("unit"),
    observedOn: text("observed_on"),
    rangeLow: doublePrecision("range_low"),
    rangeHigh: doublePrecision("range_high"),
    rangeText: text("range_text"),
    flag: text("flag"),
    page: integer("page").notNull(),
    source: text("source").notNull(),
  },
  (table) => [
    index("lab_result_user_analyte_idx").on(table.userId, table.analyteKey),
    index("lab_result_report_idx").on(table.reportId),
  ],
);

/**
 * A next step the report asked for, saved with it so the account can list what
 * is coming up and what is overdue. The due window was worked out in the
 * browser from the report's own wording; done_at is the reader's tick.
 */
export const actionItem = pgTable(
  "action_item",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reportId: uuid("report_id")
      .notNull()
      .references(() => report.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    action: text("action").notNull(),
    quote: text("quote").notNull(),
    page: integer("page").notNull(),
    dueFrom: date("due_from", { mode: "string" }),
    dueTo: date("due_to", { mode: "string" }),
    urgent: boolean("urgent").notNull().default(false),
    doneAt: timestamp("done_at", { withTimezone: true }),
  },
  (table) => [
    index("action_item_user_due_idx").on(table.userId, table.dueFrom),
    index("action_item_report_idx").on(table.reportId),
  ],
);

const tsvector = customType<{ data: string }>({
  dataType: () => "tsvector",
});

export const chunk = pgTable(
  "chunk",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reportId: uuid("report_id")
      .notNull()
      .references(() => report.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    ordinal: integer("ordinal").notNull(),
    page: integer("page").notNull(),
    endPage: integer("end_page").notNull(),
    heading: text("heading").notNull().default(""),
    kind: text("kind").notNull(),
    text: text("text").notNull(),
    embedding: vector("embedding", {
      dimensions: EMBEDDING_DIMENSIONS,
    }).notNull(),
    // Kept up to date by Postgres itself, for keyword search.
    searchText: tsvector("search_text").generatedAlwaysAs(
      sql`to_tsvector('english', "heading" || ' ' || "text")`,
    ),
  },
  (table) => [
    index("chunk_report_idx").on(table.reportId),
    index("chunk_user_idx").on(table.userId),
    index("chunk_embedding_idx").using(
      "hnsw",
      table.embedding.op("vector_cosine_ops"),
    ),
    index("chunk_search_idx").using("gin", table.searchText),
  ],
);

/**
 * One row per call to a language model: what it cost and how it went. It
 * deliberately has no column for the question, the passages or the answer.
 */
export const aiCall = pgTable(
  "ai_call",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    route: text("route").notNull(),
    model: text("model"),
    promptVersion: text("prompt_version"),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    /** In millionths of a dollar, so sums stay exact. */
    costMicros: integer("cost_micros"),
    latencyMs: integer("latency_ms").notNull(),
    /** Until the first word of a streamed answer reached the reader. */
    firstWordMs: integer("first_word_ms"),
    outcome: text("outcome").notNull(),
    cached: boolean("cached").notNull().default(false),
    userId: text("user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
  },
  (table) => [
    index("ai_call_created_idx").on(table.createdAt),
    index("ai_call_user_idx").on(table.userId),
  ],
);

export const feedback = pgTable(
  "feedback",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    aiCallId: uuid("ai_call_id")
      .notNull()
      .unique()
      .references(() => aiCall.id, { onDelete: "cascade" }),
    rating: text("rating").notNull(),
    reason: text("reason"),
    createdAt: createdAt(),
  },
  (table) => [index("feedback_created_idx").on(table.createdAt)],
);
