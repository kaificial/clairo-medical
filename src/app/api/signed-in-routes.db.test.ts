import { beforeAll, describe, expect, it } from "vitest";

import { ACCOUNTS_ENV, request, useEnv } from "@/test/routes";

// Characterization tests: they pin the status codes and cache-control headers
// of every signed-in route today, including on the 401, so moving
// cache-control into signedInRoute shows up as a diff here.

const SOURCE_KEY = "a".repeat(64);
const MISSING_ID = "00000000-0000-4000-8000-000000000000";

function vector(): number[] {
  return Array.from({ length: 384 }, (_, i) => (i === 0 ? 1 : 0));
}

const savePayload = {
  title: "Liver panel",
  sourceKey: SOURCE_KEY,
  pageCount: 2,
  embeddingModel: "local:test",
  labRows: [
    {
      name: "ALT",
      value: 90,
      valueText: "90",
      comparator: null,
      unit: "IU/L",
      date: "2026-10-08",
      printedRange: { low: 7, high: 56 },
      printedRangeText: "7-56",
      printedFlag: "high",
      page: 1,
      source: "table",
    },
  ],
  chunks: [
    {
      ordinal: 0,
      page: 1,
      endPage: 1,
      heading: "RESULTS",
      kind: "table",
      text: "ALT 90 IU/L (7-56) H",
      vector: vector(),
    },
  ],
};

async function signUp(email: string): Promise<string> {
  const { POST } = await import("@/app/api/auth/[...all]/route");
  const response = await POST(
    request("/api/auth/sign-up/email", {
      body: { email, password: "correct horse battery", name: "Test Reader" },
    }),
  );
  expect(response.status).toBe(200);
  const cookie = response.headers
    .getSetCookie()
    .find((line) => line.includes("session_token"));
  if (!cookie) throw new Error("Sign-up did not set a session cookie.");
  return cookie.split(";")[0] ?? "";
}

function idContext(id: string) {
  return { params: Promise.resolve({ id }) };
}

type Handler = (request: Request, context: never) => Promise<Response>;

interface RouteCase {
  name: string;
  method: string;
  path: string;
  body?: unknown;
  load: () => Promise<Handler>;
  context?: unknown;
}

const ROUTES: RouteCase[] = [
  {
    name: "GET /api/reports",
    method: "GET",
    path: "/api/reports",
    load: async () => (await import("@/app/api/reports/route")).GET,
  },
  {
    name: "POST /api/reports",
    method: "POST",
    path: "/api/reports",
    body: savePayload,
    load: async () => (await import("@/app/api/reports/route")).POST,
  },
  {
    name: "DELETE /api/reports",
    method: "DELETE",
    path: "/api/reports",
    load: async () => (await import("@/app/api/reports/route")).DELETE,
  },
  {
    name: "GET /api/reports/[id]",
    method: "GET",
    path: `/api/reports/${MISSING_ID}`,
    context: idContext(MISSING_ID),
    load: async () => (await import("@/app/api/reports/[id]/route")).GET,
  },
  {
    name: "DELETE /api/reports/[id]",
    method: "DELETE",
    path: `/api/reports/${MISSING_ID}`,
    context: idContext(MISSING_ID),
    load: async () => (await import("@/app/api/reports/[id]/route")).DELETE,
  },
  {
    name: "PATCH /api/steps/[id]",
    method: "PATCH",
    path: `/api/steps/${MISSING_ID}`,
    body: { done: true },
    context: idContext(MISSING_ID),
    load: async () => (await import("@/app/api/steps/[id]/route")).PATCH,
  },
  {
    name: "GET /api/labs/history",
    method: "GET",
    path: "/api/labs/history",
    load: async () => (await import("@/app/api/labs/history/route")).GET,
  },
  {
    name: "POST /api/library/search",
    method: "POST",
    path: "/api/library/search",
    body: { query: "liver", vector: vector() },
    load: async () => (await import("@/app/api/library/search/route")).POST,
  },
  {
    name: "GET /api/account/export",
    method: "GET",
    path: "/api/account/export",
    load: async () => (await import("@/app/api/account/export/route")).GET,
  },
];

function byName(name: string): RouteCase {
  const route = ROUTES.find((candidate) => candidate.name === name);
  if (!route) throw new Error(`No route case named ${name}.`);
  return route;
}

async function call(
  route: RouteCase,
  headers: Record<string, string> = {},
): Promise<Response> {
  const handle = await route.load();
  return handle(
    request(route.path, { method: route.method, body: route.body, headers }),
    (route.context ?? {}) as never,
  );
}

describe("signed-in routes with accounts switched off", () => {
  it.each(ROUTES)("$name answers 404 with no cache-control", async (route) => {
    useEnv();
    const response = await call(route);

    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBeNull();
    expect(await response.json()).toEqual({
      error: "Accounts are not enabled on this site.",
    });
  });
});

describe("signed-in routes with accounts switched on", () => {
  let cookie: string;

  beforeAll(async () => {
    useEnv(ACCOUNTS_ENV);
    cookie = await signUp("characterize@example.com");
  });

  it.each(ROUTES)(
    "$name answers 401 with no cache-control when signed out",
    async (route) => {
      const response = await call(route);

      expect(response.status).toBe(401);
      expect(response.headers.get("cache-control")).toBeNull();
      expect(await response.json()).toEqual({ error: "Sign in to use this." });
    },
  );

  it("saves, reads, lists, searches and deletes with the headers they send today", async () => {
    const auth = { cookie };
    const list = byName("GET /api/reports");
    const save = byName("POST /api/reports");
    const clear = byName("DELETE /api/reports");
    const read = byName("GET /api/reports/[id]");
    const remove = byName("DELETE /api/reports/[id]");
    const history = byName("GET /api/labs/history");
    const search = byName("POST /api/library/search");
    const exported = byName("GET /api/account/export");

    const saved = await call(save, auth);
    expect(saved.status).toBe(201);
    expect(saved.headers.get("cache-control")).toBeNull();
    const { id } = (await saved.json()) as { id: string };
    expect(id).toMatch(/^[0-9a-f-]{36}$/);

    const listed = await call(list, auth);
    expect(listed.status).toBe(200);
    expect(listed.headers.get("cache-control")).toBe("no-store");
    expect(
      ((await listed.json()) as { reports: unknown[] }).reports,
    ).toHaveLength(1);

    const own = { ...read, path: `/api/reports/${id}`, context: idContext(id) };
    const found = await call(own, auth);
    expect(found.status).toBe(200);
    expect(found.headers.get("cache-control")).toBe("no-store");

    const missing = await call(read, auth);
    expect(missing.status).toBe(404);
    expect(missing.headers.get("cache-control")).toBeNull();
    expect(await missing.json()).toEqual({
      error: "No saved report with that id.",
    });

    const notUuid = await call(
      { ...read, path: "/api/reports/nope", context: idContext("nope") },
      auth,
    );
    expect(notUuid.status).toBe(404);

    const readings = await call(history, auth);
    expect(readings.status).toBe(200);
    expect(readings.headers.get("cache-control")).toBe("no-store");
    expect(
      ((await readings.json()) as { readings: unknown[] }).readings,
    ).toHaveLength(1);

    const upper = await call(
      { ...history, path: "/api/labs/history?analyte=ALT" },
      auth,
    );
    expect(upper.status).toBe(400);
    expect(upper.headers.get("cache-control")).toBeNull();
    expect(await upper.json()).toEqual({
      error: "Expected ?analyte= to be a test key such as alt.",
    });

    const hits = await call(search, auth);
    expect(hits.status).toBe(200);
    expect(hits.headers.get("cache-control")).toBe("no-store");
    expect(await hits.json()).toEqual({ hits: expect.any(Array) });

    const badSearch = await call({ ...search, body: { query: "x" } }, auth);
    expect(badSearch.status).toBe(400);
    expect(await badSearch.json()).toEqual({
      error: "Expected { query, vector }.",
    });

    const download = await call(exported, auth);
    expect(download.status).toBe(200);
    expect(download.headers.get("cache-control")).toBe("no-store");
    expect(download.headers.get("content-type")).toBe(
      "application/json; charset=utf-8",
    );
    expect(download.headers.get("content-disposition")).toMatch(
      /^attachment; filename="clairo-data-\d{4}-\d{2}-\d{2}\.json"$/,
    );
    expect(await download.text()).not.toContain('"vector"');

    const deleted = await call(
      { ...remove, path: `/api/reports/${id}`, context: idContext(id) },
      auth,
    );
    expect(deleted.status).toBe(204);
    expect(deleted.headers.get("cache-control")).toBeNull();

    const again = await call(
      { ...remove, path: `/api/reports/${id}`, context: idContext(id) },
      auth,
    );
    expect(again.status).toBe(404);

    const cleared = await call(clear, auth);
    expect(cleared.status).toBe(200);
    expect(cleared.headers.get("cache-control")).toBeNull();
    expect(await cleared.json()).toEqual({ deleted: 0 });
  });

  it("answers 400 naming the shape for a save that does not match", async () => {
    const save = byName("POST /api/reports");
    const response = await call({ ...save, body: { title: "x" } }, { cookie });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error:
        "Expected { title, sourceKey, pageCount, embeddingModel, labRows, chunks }.",
    });
  });

  it("saves next steps with a report and ticks them off", async () => {
    const auth = { cookie };
    const save = byName("POST /api/reports");
    const read = byName("GET /api/reports/[id]");
    const tick = byName("PATCH /api/steps/[id]");

    const saved = await call(
      {
        ...save,
        body: {
          ...savePayload,
          sourceKey: "b".repeat(64),
          actions: [
            {
              kind: "follow-up",
              action: "Repeat liver tests",
              quote: "Please repeat these tests in 2 weeks.",
              page: 1,
              due: { from: "2026-10-22", to: "2026-10-22" },
              urgent: false,
            },
          ],
        },
      },
      auth,
    );
    expect(saved.status).toBe(201);
    const { id } = (await saved.json()) as { id: string };

    const found = await call(
      { ...read, path: `/api/reports/${id}`, context: idContext(id) },
      auth,
    );
    const { steps } = (await found.json()) as { steps: { id: string }[] };
    const stepId = steps[0]?.id ?? "";

    const done = await call(
      { ...tick, path: `/api/steps/${stepId}`, context: idContext(stepId) },
      auth,
    );
    expect(done.status).toBe(204);

    const missing = await call(tick, auth);
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({
      error: "No saved step with that id.",
    });

    const badBody = await call({ ...tick, body: { done: "yes" } }, auth);
    expect(badBody.status).toBe(400);
    expect(await badBody.json()).toEqual({ error: "Expected { done }." });

    const backwards = await call(
      {
        ...save,
        body: {
          ...savePayload,
          actions: [
            {
              kind: "follow-up",
              action: "x",
              quote: "x",
              page: 1,
              due: { from: "2026-10-22", to: "2026-10-01" },
              urgent: false,
            },
          ],
        },
      },
      auth,
    );
    expect(backwards.status).toBe(400);

    await call(byName("DELETE /api/reports"), auth);
  });
});
