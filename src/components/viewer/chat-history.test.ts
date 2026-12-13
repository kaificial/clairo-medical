import { describe, expect, it } from "vitest";

import { MAX_HISTORY_MESSAGES } from "@/lib/api-contract";

import { toHistory, type FinishedTurn } from "./chat-history";

function turns(count: number): FinishedTurn[] {
  return Array.from({ length: count }, (_, index) => ({
    question: `Question ${index + 1}`,
    answer: `Answer ${index + 1}`,
    status: "done" as const,
  }));
}

describe("toHistory", () => {
  it("pairs each finished question with its answer, in order", () => {
    expect(toHistory(turns(2))).toEqual([
      { role: "user", content: "Question 1" },
      { role: "assistant", content: "Answer 1" },
      { role: "user", content: "Question 2" },
      { role: "assistant", content: "Answer 2" },
    ]);
  });

  it("leaves out answers that failed or are still arriving", () => {
    const history = toHistory([
      { question: "Kept", answer: "Yes", status: "done" },
      { question: "Broke", answer: "Half", status: "error" },
      { question: "Typing", answer: "", status: "streaming" },
    ]);

    expect(history.map((message) => message.content)).toEqual(["Kept", "Yes"]);
  });

  // The 12th question used to send 22 messages, which the server refuses.
  it("never sends more than the server accepts, keeping the newest", () => {
    const history = toHistory(turns(15));

    expect(history).toHaveLength(MAX_HISTORY_MESSAGES);
    expect(history[0]).toEqual({ role: "user", content: "Question 6" });
    expect(history.at(-1)).toEqual({ role: "assistant", content: "Answer 15" });
  });

  it("always starts with a question, never half a turn", () => {
    for (const count of [10, 11, 12, 30]) {
      expect(toHistory(turns(count))[0]?.role).toBe("user");
    }
  });
});
