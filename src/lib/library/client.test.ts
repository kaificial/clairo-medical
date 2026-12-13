import { afterEach, describe, expect, it, vi } from "vitest";

import { MAX_SAVED_PASSAGES } from "@/lib/api-contract";
import type { Chunk } from "@/lib/pdf";

const embed = vi.hoisted(() =>
  vi.fn(async (texts: string[]) => texts.map(() => [0.5, 0.25])),
);

vi.mock("@/lib/embeddings", () => ({
  createLocalEmbedder: () => ({
    model: { key: "test-model" },
    passages: embed,
    query: embed,
  }),
}));

const { saveToLibrary } = await import("./client");

function passages(count: number): Chunk[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `c${index}`,
    text: `Passage ${index}`,
    page: 1,
    endPage: 1,
    headings: [],
    kind: "prose" as const,
  }));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("saveToLibrary", () => {
  it("embeds only the passages that will be saved", async () => {
    let sent: { chunks: unknown[] } | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_: string, init: RequestInit) => {
        sent = JSON.parse(String(init.body)) as typeof sent;
        return Response.json({ id: "r1" });
      }),
    );

    const result = await saveToLibrary({
      title: "Long report",
      documentId: "file:abc",
      pageCount: 40,
      labRows: [],
      chunks: passages(MAX_SAVED_PASSAGES + 25),
    });

    expect(embed).toHaveBeenCalledTimes(1);
    expect(embed.mock.calls[0]?.[0]).toHaveLength(MAX_SAVED_PASSAGES);
    expect(sent?.chunks).toHaveLength(MAX_SAVED_PASSAGES);
    expect(result).toEqual({ id: "r1", dropped: 25 });
  });
});
