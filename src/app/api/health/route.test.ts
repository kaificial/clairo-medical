import { afterEach, describe, expect, it, vi } from "vitest";

import { useEnv } from "@/test/routes";

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Stands in for the database module: opening and querying take as long as told. */
function fakeDatabase({
  openMs,
  queryMs,
}: {
  openMs: number;
  queryMs: number;
}) {
  vi.doMock("@/lib/db/client", () => ({
    databaseConfigured: true,
    database: async () => {
      await wait(openMs);
      return { execute: () => wait(queryMs) };
    },
  }));
}

async function health() {
  const { GET } = await import("./route");
  const response = await GET();
  return (await response.json()) as {
    status: string;
    checks: { database: string; redis: string };
  };
}

afterEach(() => {
  vi.doUnmock("@/lib/db/client");
});

// Each test loads the route, and with it the AI and auth libraries, afresh.
// Under coverage, with every file running at once, that alone can pass the
// 5 second default.
describe("GET /api/health", { timeout: 20_000 }, () => {
  it("says ok with every check off when nothing is configured", async () => {
    useEnv();
    expect(await health()).toMatchObject({
      status: "ok",
      checks: { database: "off", redis: "off" },
    });
  });

  // A fresh server opens its database on the first request. That used to
  // count against the 2 second query limit and report "degraded".
  it("gives a database that is still opening more than 2 seconds", async () => {
    useEnv();
    fakeDatabase({ openMs: 2_500, queryMs: 0 });
    expect(await health()).toMatchObject({
      status: "ok",
      checks: { database: "ok" },
    });
  });

  it("reports degraded when an open database stops answering", async () => {
    useEnv();
    fakeDatabase({ openMs: 0, queryMs: 2_500 });
    expect(await health()).toMatchObject({
      status: "degraded",
      checks: { database: "down" },
    });
  });

  it("reports degraded when the database cannot be opened", async () => {
    useEnv();
    vi.doMock("@/lib/db/client", () => ({
      databaseConfigured: true,
      database: () => Promise.reject(new Error("connection refused")),
    }));
    expect(await health()).toMatchObject({
      status: "degraded",
      checks: { database: "down" },
    });
  });
});
