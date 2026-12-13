import { describe, expect, it, vi } from "vitest";

import { request, useEnv } from "@/test/routes";

const SECRET = "cron-secret-for-tests-only";

function call(authorization?: string) {
  return request("/api/cron/cleanup", {
    method: "GET",
    origin: null,
    headers: authorization ? { authorization } : {},
  });
}

describe("GET /api/cron/cleanup", () => {
  it("refuses everyone when no CRON_SECRET is set", async () => {
    useEnv({ DATABASE_URL: "pglite:memory" });
    const { GET } = await import("./route");

    expect((await GET(call(`Bearer ${SECRET}`))).status).toBe(401);
    expect((await GET(call("Bearer "))).status).toBe(401);
  });

  it("refuses a missing or wrong secret", async () => {
    useEnv({ DATABASE_URL: "pglite:memory", CRON_SECRET: SECRET });
    const { GET } = await import("./route");

    expect((await GET(call())).status).toBe(401);
    expect((await GET(call(`Bearer ${SECRET}x`))).status).toBe(401);
    expect((await GET(call(SECRET))).status).toBe(401);
  });

  it("skips quietly when there is no database", async () => {
    useEnv({ CRON_SECRET: SECRET });
    const { GET } = await import("./route");
    const response = await GET(call(`Bearer ${SECRET}`));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ skipped: "no database" });
  });

  it("cleans up and reports what it removed", async () => {
    useEnv({ DATABASE_URL: "pglite:memory", CRON_SECRET: SECRET });
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const { GET } = await import("./route");
    const response = await GET(call(`Bearer ${SECRET}`));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      sessions: expect.any(Number),
      verifications: expect.any(Number),
      aiCalls: expect.any(Number),
    });
    info.mockRestore();
  });

  it("logs and answers with JSON when the cleanup throws", async () => {
    useEnv({ DATABASE_URL: "pglite:memory", CRON_SECRET: SECRET });
    vi.doMock("@/lib/db/usage", () => ({
      cleanUp: () => Promise.reject(new Error("database went away")),
    }));
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const { GET } = await import("./route");
      const response = await GET(call(`Bearer ${SECRET}`));

      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ error: "Cleanup failed." });
      expect(logged).toHaveBeenCalledWith(
        expect.stringContaining("[cron] cleanup failed"),
      );
    } finally {
      logged.mockRestore();
      vi.doUnmock("@/lib/db/usage");
    }
  });
});
