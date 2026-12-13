import type { ErrorEvent } from "@sentry/nextjs";

/**
 * Error messages are kept only when they are short and contain no digits,
 * like "pdf.js failed to load". Anything longer, or with numbers in it, could
 * be quoting a reader's report ("Hemoglobin 9.1 g/dL"), so it is replaced.
 * The error type and the stack, which are what fixing a bug needs, always
 * stay.
 */
const MAX_KEPT_MESSAGE = 60;

function redact(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  return value.length <= MAX_KEPT_MESSAGE && !/\d/.test(value)
    ? value
    : `[message removed, ${value.length} characters]`;
}

/**
 * Everything an error report could carry from a reader's document is removed
 * before it leaves: request bodies, cookies, query strings, breadcrumbs (which
 * can record text on screen), the user, and any extra data. What is left is the
 * error type, a short message and the stack, which is what fixing a bug needs.
 */
export function scrubEvent<T extends ErrorEvent>(event: T): T {
  const scrubbed: T = { ...event };

  if (scrubbed.request) {
    scrubbed.request = {
      method: scrubbed.request.method,
      // The path, without the query string, which could hold a search.
      url: scrubbed.request.url?.split("?")[0],
    };
  }
  delete scrubbed.user;
  delete scrubbed.breadcrumbs;
  delete scrubbed.extra;
  if (scrubbed.contexts) {
    const { os, browser, runtime, trace } = scrubbed.contexts;
    scrubbed.contexts = { os, browser, runtime, trace };
  }

  scrubbed.message = redact(scrubbed.message);
  if (scrubbed.exception?.values) {
    scrubbed.exception = {
      ...scrubbed.exception,
      values: scrubbed.exception.values.map((value) => ({
        ...value,
        value: redact(value.value),
        stacktrace: value.stacktrace && {
          ...value.stacktrace,
          frames: value.stacktrace.frames?.map((frame) => {
            // Local variables at the moment of the crash could be anything,
            // including the text of the report being read.
            const kept = { ...frame };
            delete kept.vars;
            return kept;
          }),
        },
      })),
    };
  }
  return scrubbed;
}
