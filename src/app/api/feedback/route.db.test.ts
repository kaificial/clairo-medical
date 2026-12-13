import { randomUUID } from "node:crypto";

import { beforeEach, describe, expect, it } from "vitest";

import { request, useEnv } from "@/test/routes";

/** Writes one usage record, the way an answered question would. */
async function answered(): Promise<string> {
  const { database } = await import("@/lib/db/client");
  const { recordCall } = await import("@/lib/db/usage");
  return recordCall(await database(), {
    route: "chat",
    model: "google/test",
    promptVersion: "chat-2",
    inputTokens: 10,
    outputTokens: 5,
    costMicros: 0,
    latencyMs: 120,
    firstWordMs: null,
    outcome: "ok",
    cached: false,
    userId: null,
  });
}

describe("POST /api/feedback without a database", () => {
  it("answers 404", async () => {
    useEnv();
    const { POST } = await import("./route");
    const response = await POST(
      request("/api/feedback", {
        body: { answerId: randomUUID(), rating: "up" },
      }),
    );

    expect(response.status).toBe(404);
  });
});

describe("POST /api/feedback with a database", () => {
  beforeEach(() => useEnv({ DATABASE_URL: "pglite:memory" }));

  it("refuses a rating that did not come from this site", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      request("/api/feedback", {
        origin: null,
        body: { answerId: await answered(), rating: "up" },
      }),
    );

    expect(response.status).toBe(403);
  });

  it("refuses a reason that is not on the fixed list", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      request("/api/feedback", {
        body: {
          answerId: await answered(),
          rating: "down",
          reason: "my notes",
        },
      }),
    );

    expect(response.status).toBe(400);
  });

  it("answers 404 for an answer it never recorded", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      request("/api/feedback", {
        body: { answerId: randomUUID(), rating: "up" },
      }),
    );

    expect(response.status).toBe(404);
  });

  it("records a rating, and a second rating replaces the first", async () => {
    const { POST } = await import("./route");
    const answerId = await answered();

    const first = await POST(
      request("/api/feedback", { body: { answerId, rating: "up" } }),
    );
    const second = await POST(
      request("/api/feedback", {
        body: { answerId, rating: "down", reason: "unclear" },
      }),
    );
    expect(first.status).toBe(204);
    expect(second.status).toBe(204);

    const { database } = await import("@/lib/db/client");
    const { feedback } = await import("@/lib/db/schema");
    const { eq } = await import("drizzle-orm");
    const rows = await (
      await database()
    )
      .select()
      .from(feedback)
      .where(eq(feedback.aiCallId, answerId));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ rating: "down", reason: "unclear" });
  });
});
