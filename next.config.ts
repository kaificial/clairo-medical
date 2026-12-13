import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";

// Imported for its side effect: a bad environment variable fails the build
// right here, with a readable message, instead of at runtime.
import "./src/env";

const isDev = process.env.NODE_ENV === "development";

interface Manifest {
  name?: string;
  version: string;
  dependencies?: Record<string, string>;
}

/**
 * An installed package's package.json, found by walking up from its entry
 * file. Some packages don't let you import their package.json directly.
 */
function manifestOf(from: NodeJS.Require, name: string): Manifest {
  let dir = path.dirname(from.resolve(name));
  for (;;) {
    const file = path.join(dir, "package.json");
    if (existsSync(file)) {
      const found = JSON.parse(readFileSync(file, "utf8")) as Manifest;
      if (found.name === name) return found;
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      throw new Error(`Could not find ${name}'s package.json.`);
    }
    dir = parent;
  }
}

const fromApp = createRequire(path.join(process.cwd(), "package.json"));
const fromTransformers = createRequire(
  fromApp.resolve("@huggingface/transformers"),
);
const tesseract = manifestOf(fromApp, "tesseract.js");
// tesseract.js asks for the core version it depends on, minus the range sign.
const tesseractCore = tesseract.dependencies?.["tesseract.js-core"]?.replace(
  /^\D+/,
  "",
);
if (!tesseractCore) {
  throw new Error("tesseract.js no longer lists tesseract.js-core.");
}
const onnxRuntime = manifestOf(fromTransformers, "onnxruntime-web");

/**
 * The OCR engine and the on-device search runtime load their code from
 * jsDelivr, at URLs built from the installed versions. Only those exact
 * versions are allowed, since jsDelivr will serve any package to anyone.
 */
const JSDELIVR = "https://cdn.jsdelivr.net/npm";
const CDN_SCRIPTS = [
  `${JSDELIVR}/tesseract.js@v${tesseract.version}/`,
  `${JSDELIVR}/tesseract.js-core@v${tesseractCore}/`,
  `${JSDELIVR}/onnxruntime-web@${onnxRuntime.version}/`,
];

// On-device search and OCR download their models from these places the first
// time they are used. Nothing about the reader's document goes to them.
const MODEL_SOURCES = [
  "https://huggingface.co",
  "https://*.huggingface.co",
  "https://*.hf.co",
  `${JSDELIVR}/@tesseract.js-data/eng/`,
  ...CDN_SCRIPTS,
];

/**
 * The browser's rulebook for this site: where scripts, styles and downloads
 * may come from. Anything not listed is blocked, which limits the damage if
 * something malicious ever got onto a page.
 *
 * - 'unsafe-inline' is needed by Next.js and the theme script without nonces,
 *   which would force every page to render on each request.
 * - 'wasm-unsafe-eval' lets the OCR engine and the embedding model run
 *   WebAssembly.
 * - blob: workers are how the OCR engine starts its background thread.
 * - 'unsafe-eval' only in development, where React needs it for error stacks.
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob: ${CDN_SCRIPTS.join(" ")}${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self' data:",
  "media-src 'self'",
  `connect-src 'self' blob: data: ${MODEL_SOURCES.join(" ")}`,
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  // Always use HTTPS for the next two years, subdomains included.
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains",
  },
  // Don't let the browser guess a file's type from its contents.
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Other sites see only our domain, never the page someone was on.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Clairo never needs the camera, microphone, location or payments.
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=()",
  },
  // Keep other windows from reaching into this one.
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,

  // The local database loads its WebAssembly from its own package folder at
  // runtime, so it has to stay a plain Node package instead of being bundled.
  serverExternalPackages: [
    "@electric-sql/pglite",
    "@electric-sql/pglite-pgvector",
  ],

  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

/**
 * Sentry only wraps the build when it is configured, so a site without it
 * builds exactly as before. Browser reports go through /monitoring on our own
 * domain, so the security policy above needs no new address, and source maps
 * are uploaded only when SENTRY_AUTH_TOKEN is set.
 */
export default process.env.NEXT_PUBLIC_SENTRY_DSN
  ? withSentryConfig(nextConfig, {
      org: process.env.SENTRY_ORG,
      project: process.env.SENTRY_PROJECT,
      authToken: process.env.SENTRY_AUTH_TOKEN,
      tunnelRoute: "/monitoring",
      silent: !process.env.CI,
      telemetry: false,
      // Performance tracing is off, so the navigation hook it asks for isn't
      // needed.
      suppressOnRouterTransitionStartWarning: true,
      sourcemaps: { disable: !process.env.SENTRY_AUTH_TOKEN },
    })
  : nextConfig;
