import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: [
      {
        find: "@",
        replacement: fileURLToPath(new URL("./src", import.meta.url)),
      },
      // Tests run as plain Node, where "server-only" throws on import. Next
      // swaps in this same empty file when it builds server code.
      {
        find: /^server-only$/,
        replacement: fileURLToPath(
          new URL("./node_modules/server-only/empty.js", import.meta.url),
        ),
      },
    ],
  },
  test: {
    environment: "node",
    clearMocks: true,
    // The floor sits about 3 points under today's numbers: coverage can only
    // go up, but one small untested helper doesn't fail the build. Raise it
    // when coverage rises. The database code is covered by the db project,
    // not counted here.
    coverage: {
      provider: "v8",
      include: ["src/lib/**"],
      exclude: ["src/lib/**/*.test.ts", "src/lib/db/**"],
      reporter: ["text-summary", "html"],
      thresholds: { statements: 81, branches: 76, functions: 80, lines: 82 },
    },
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: ["src/**/*.test.{ts,tsx}", "evals/**/*.test.ts"],
          exclude: ["src/**/*.db.test.ts"],
        },
      },
      {
        extends: true,
        test: {
          // A real Postgres with pgvector (PGlite), running in process.
          name: "db",
          include: ["src/**/*.db.test.ts"],
          testTimeout: 30 * 1000,
        },
      },
      {
        extends: true,
        test: {
          name: "eval",
          include: ["evals/**/*.eval.ts"],
          // The first run downloads three models, which takes a while, so the
          // eval runs one file at a time.
          testTimeout: 15 * 60 * 1000,
          hookTimeout: 60 * 1000,
          fileParallelism: false,
        },
      },
    ],
  },
});
