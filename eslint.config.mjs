import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      "react/no-unescaped-entities": "off",
    },
  },
  {
    // Code that ships to the browser may borrow types from server modules,
    // which vanish at build time, but never values: one would drag the
    // database driver, Redis or secret settings into the client bundle.
    files: [
      "src/components/**",
      "src/lib/ai/client.ts",
      "src/lib/auth/client.ts",
      "src/lib/library/**",
    ],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@/env",
              allowTypeImports: true,
              message:
                "Server settings. Import only its types from client code.",
            },
            { name: "server-only", message: "This file runs in the browser." },
          ],
          patterns: [
            {
              group: [
                "@/lib/db/*",
                "@/lib/redis/*",
                "@/lib/auth/config",
                "@/lib/auth/route",
                "@/lib/auth/server",
                "@/lib/ai/config",
                "@/lib/ai/fallback",
                "@/lib/ai/lab-extraction",
                "@/lib/ai/providers",
                "@/lib/ai/server",
                "@/lib/limits",
              ],
              allowTypeImports: true,
              message: "Server code. Import only its types from client code.",
            },
          ],
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint config next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Written by our own tools, not code we maintain.
    "coverage/**",
    "playwright-report/**",
    "test-results/**",
    "lighthouse-results/**",
    "evals/.cache/**",
  ]),
]);

export default eslintConfig;
