import { describe, expect, it } from "vitest";

import { NEVER_CACHE, OFFLINE_PAGES, workerSource } from "./worker-source";

describe("service worker", () => {
  it("is valid JavaScript", () => {
    expect(() => new Function(workerSource("test"))).not.toThrow();
  });

  it("never caches the API or anything personal", () => {
    for (const prefix of ["/api/", "/account", "/admin", "/sign-in"]) {
      expect(NEVER_CACHE).toContain(prefix);
      expect(OFFLINE_PAGES.some((page) => page.startsWith(prefix))).toBe(false);
    }
  });

  it("names its cache after the build, so a deploy replaces old copies", () => {
    expect(workerSource("1.0.0-abc1234")).toContain('"clairo-1.0.0-abc1234"');
  });

  it("installs with whatever it could cache when one page fails", async () => {
    const added: string[] = [];
    const handlers = new Map<string, (event: unknown) => void>();
    let skipped = false;
    const self = {
      addEventListener: (type: string, handler: (event: unknown) => void) =>
        handlers.set(type, handler),
      skipWaiting: () => {
        skipped = true;
      },
    };
    const caches = {
      open: async () => ({
        add: async (url: string) => {
          if (url === "/privacy") throw new TypeError("Failed to fetch");
          added.push(url);
        },
      }),
    };
    new Function("self", "caches", workerSource("test"))(self, caches);

    let installed: Promise<unknown> = Promise.resolve();
    handlers.get("install")?.({
      waitUntil: (work: Promise<unknown>) => {
        installed = work;
      },
    });

    await installed;
    expect(skipped).toBe(true);
    expect(added).toEqual(["/", "/viewer", "/terms", "/example-medical.pdf"]);
  });
});
