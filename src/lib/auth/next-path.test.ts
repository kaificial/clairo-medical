import { describe, expect, it } from "vitest";

import { safeNextPath } from "./next-path";

describe("safeNextPath", () => {
  it("keeps a path on this site", () => {
    expect(safeNextPath("/viewer?example=1")).toBe("/viewer?example=1");
    expect(safeNextPath("/account#reports")).toBe("/account#reports");
  });

  it("refuses anything that could leave the site", () => {
    for (const next of [
      "https://evil.example",
      "//evil.example",
      "/\\evil.example",
      "javascript:alert(1)",
      "account",
      "",
    ]) {
      expect(safeNextPath(next)).toBe("/account");
    }
    expect(safeNextPath(undefined)).toBe("/account");
    expect(safeNextPath(["/a", "/b"])).toBe("/account");
  });
});
