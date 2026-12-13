import { beforeAll, describe, expect, it, vi } from "vitest";

import { ACCOUNTS_ENV, request, useEnv } from "@/test/routes";

/** Signs a new reader up through Better Auth and returns their cookie. */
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

async function echoRoute() {
  const { signedInRoute } = await import("./route");
  return signedInRoute("save", async (_request, user) =>
    Response.json({ userId: user.id, email: user.email }),
  );
}

describe("signedInRoute with accounts switched off", () => {
  it("answers 404, as if the route did not exist", async () => {
    useEnv();
    const handle = await echoRoute();
    const response = await handle(request("/api/x", { method: "GET" }), {});

    expect(response.status).toBe(404);
  });
});

describe("signedInRoute with accounts switched on", () => {
  let cookie: string;

  beforeAll(async () => {
    useEnv(ACCOUNTS_ENV);
    cookie = await signUp("reader@example.com");
  });

  it("answers 401 with no session", async () => {
    const handle = await echoRoute();
    const response = await handle(request("/api/x", { method: "GET" }), {});

    expect(response.status).toBe(401);
  });

  it("answers 401 for a made up session cookie", async () => {
    const handle = await echoRoute();
    const response = await handle(
      request("/api/x", {
        method: "GET",
        headers: { cookie: "better-auth.session_token=not-a-real-token" },
      }),
      {},
    );

    expect(response.status).toBe(401);
  });

  it("passes the signed-in reader to the handler", async () => {
    const handle = await echoRoute();
    const response = await handle(
      request("/api/x", { method: "GET", headers: { cookie } }),
      {},
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      email: "reader@example.com",
    });
  });

  it("refuses a change that did not come from this site", async () => {
    const handle = await echoRoute();
    const noOrigin = await handle(
      request("/api/x", {
        method: "DELETE",
        origin: null,
        headers: { cookie },
      }),
      {},
    );
    const elsewhere = await handle(
      request("/api/x", {
        method: "DELETE",
        origin: "https://evil.example",
        headers: { cookie },
      }),
      {},
    );

    expect(noOrigin.status).toBe(403);
    expect(elsewhere.status).toBe(403);
  });

  it("hides what went wrong when the handler throws", async () => {
    const { signedInRoute } = await import("./route");
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const handle = signedInRoute("library", async () => {
      throw new Error("relation does not exist");
    });
    const response = await handle(
      request("/api/x", { method: "GET", headers: { cookie } }),
      {},
    );

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: "Something went wrong on our side. Try again.",
    });
    error.mockRestore();
  });

  it("rate limits by account: the save limit is 10 a minute", async () => {
    // Fresh modules mean a fresh in-memory limiter, so earlier tests in this
    // file don't count. The database, and so the session, carry over.
    useEnv(ACCOUNTS_ENV);
    const handle = await echoRoute();
    const send = () =>
      handle(request("/api/x", { method: "DELETE", headers: { cookie } }), {});

    for (let i = 0; i < 10; i += 1) expect((await send()).status).toBe(200);
    expect((await send()).status).toBe(429);
  });

  it("limits made up session cookies per address before asking the database", async () => {
    useEnv(ACCOUNTS_ENV);
    const handle = await echoRoute();
    const { getAuth } = await import("./server");
    const auth = await getAuth();
    if (!auth) throw new Error("Accounts should be on.");
    const lookups = vi.spyOn(auth.api, "getSession");
    const forged = () =>
      handle(
        request("/api/x", {
          method: "GET",
          headers: {
            cookie: "better-auth.session_token=forged",
            "x-real-ip": "192.0.2.50",
          },
        }),
        {},
      );

    for (let i = 0; i < 240; i += 1) expect((await forged()).status).toBe(401);
    expect((await forged()).status).toBe(429);
    expect((await forged()).status).toBe(429);
    expect(lookups).toHaveBeenCalledTimes(240);
    lookups.mockRestore();
  });

  it("doesn't count requests without a session cookie toward that limit", async () => {
    useEnv(ACCOUNTS_ENV);
    const handle = await echoRoute();
    for (let i = 0; i < 300; i += 1) {
      const response = await handle(
        request("/api/x", {
          method: "GET",
          headers: { "x-real-ip": "192.0.2.51" },
        }),
        {},
      );
      expect(response.status).toBe(401);
    }
  });

  it("lists only the signed-in reader's own reports", async () => {
    const { GET } = await import("@/app/api/reports/route");
    const response = await GET(
      request("/api/reports", { method: "GET", headers: { cookie } }),
      {},
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ reports: [] });
  });
});
