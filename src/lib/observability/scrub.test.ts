import type { ErrorEvent } from "@sentry/nextjs";
import { describe, expect, it } from "vitest";

import { scrubEvent } from "./scrub";

const REPORT =
  "Patient: Jane Example. Hemoglobin 9.1 g/dL (L). Impression: iron deficiency anaemia, follow up with haematology.";

describe("scrubEvent", () => {
  it("keeps nothing from a reader's report", () => {
    const event: ErrorEvent = {
      type: undefined,
      message: `Could not parse: ${REPORT.repeat(5)}`,
      request: {
        method: "POST",
        url: "https://clairo.example/api/chat?q=hemoglobin",
        data: { question: "Am I anemic?", passages: [REPORT] },
        cookies: { "better-auth.session_token": "secret" },
        headers: { cookie: "better-auth.session_token=secret" },
        query_string: "q=hemoglobin",
      },
      user: { email: "jane@example.com", ip_address: "1.2.3.4" },
      breadcrumbs: [{ message: `Selected text: ${REPORT}` }],
      extra: { passages: [REPORT] },
      contexts: {
        browser: { name: "Chrome" },
        state: { state: { type: "redux", value: { report: REPORT } } },
      },
      exception: {
        values: [
          {
            type: "TypeError",
            value: `Bad row ${REPORT.repeat(3)}`,
            stacktrace: {
              frames: [
                {
                  filename: "lab-results.tsx",
                  lineno: 12,
                  vars: { row: REPORT },
                },
              ],
            },
          },
        ],
      },
    };

    const scrubbed = scrubEvent(event);
    const sent = JSON.stringify(scrubbed);

    expect(sent).not.toContain("iron deficiency");
    expect(sent).not.toContain("Am I anemic");
    expect(sent).not.toContain("secret");
    expect(sent).not.toContain("jane@example.com");
    expect(sent).not.toContain("hemoglobin");
    expect(scrubbed.request).toEqual({
      method: "POST",
      url: "https://clairo.example/api/chat",
    });
    expect(scrubbed.exception?.values?.[0]?.type).toBe("TypeError");
    expect(scrubbed.exception?.values?.[0]?.stacktrace?.frames?.[0]).toEqual({
      filename: "lab-results.tsx",
      lineno: 12,
    });
    expect(scrubbed.contexts).toEqual({ browser: { name: "Chrome" } });
  });

  it("replaces a message that could be quoting a report", () => {
    const scrubbed = scrubEvent({
      type: undefined,
      exception: {
        values: [{ type: "Error", value: "Could not read Hemoglobin 9.1" }],
      },
    });
    expect(scrubbed.exception?.values?.[0]?.value).toBe(
      "[message removed, 29 characters]",
    );
  });

  it("keeps a short error message whole", () => {
    const scrubbed = scrubEvent({
      type: undefined,
      exception: {
        values: [{ type: "Error", value: "pdf.js failed to load" }],
      },
    });
    expect(scrubbed.exception?.values?.[0]?.value).toBe(
      "pdf.js failed to load",
    );
  });
});
