"use client";

import { ArrowRight, ArrowUp, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { MAX_QUESTION_CHARS } from "@/lib/api-contract";
import type { Search } from "@/lib/retrieval";
import { cn } from "@/lib/utils";

import { AnswerFeedback } from "./answer-feedback";
import { AnswerStyleControl } from "./answer-style-control";
import { AnswerText } from "./answer-text";
import { cascade, HOVER_ARROW, RISE_IN } from "./list-motion";
import { useChat, type Turn } from "./use-chat";

const SUGGESTIONS = [
  "What is out of the normal range?",
  "Summarise this in plain language",
  "What should I ask my doctor?",
] as const;

/** Languages written right to left, so their answers run that way too. */
const RIGHT_TO_LEFT = new Set(["ar"]);

/** Three dots that bob in turn while the answer is on its way. */
function Typing() {
  return (
    <span
      aria-hidden
      className="text-muted-foreground flex h-4 items-center gap-1"
    >
      {[0, 1, 2].map((dot) => (
        <span
          key={dot}
          className="size-1.5 rounded-full bg-current motion-safe:animate-[typing-dot_1.1s_ease-in-out_infinite]"
          style={{ animationDelay: `${dot * 140}ms` }}
        />
      ))}
    </span>
  );
}

/**
 * What a screen reader hears about the latest answer: that one is being
 * written, then the answer itself once it is finished, so nobody has to go
 * looking for it. Page markers are read as words.
 */
function announcement(turn: Turn | undefined): string {
  if (!turn) return "";
  if (turn.status === "streaming") return "Writing an answer.";
  if (turn.status === "stopped") return "Answer stopped.";
  if (turn.status !== "done") return "";
  const plain = turn.answer
    .replace(/\[p\.(\d+)\]/g, "(page $1)")
    .replace(/[*_#`]/g, "");
  return `Answer: ${plain}`;
}

export function ChatPanel({
  search,
  onJump,
}: {
  search: Search | null;
  onJump: (page: number) => void;
}) {
  const { turns, busy, ready, unavailable, ask, stop } = useChat(search);
  const [draft, setDraft] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const node = scrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [turns]);

  function send(question: string) {
    if (!ready) return;
    setDraft("");
    void ask(question);
  }

  if (unavailable) {
    return (
      <section className="flex flex-col" aria-label="Ask about this report">
        <p
          role="status"
          tabIndex={-1}
          // The question box goes away with the rest of the chat, so when it
          // had focus, the reader lands on this message instead of nowhere.
          ref={(node) => {
            if (node && document.activeElement === document.body) node.focus();
          }}
          className="text-muted-foreground px-4 py-5 text-sm outline-none"
        >
          Questions aren&apos;t available right now. Lab results, next steps and
          search still work.
        </p>
      </section>
    );
  }

  const canSend = ready && draft.trim().length > 0;

  return (
    <section className="flex flex-col" aria-label="Ask about this report">
      <header className="border-foreground/10 flex flex-wrap items-end gap-3 border-b px-4 pt-3 pb-4">
        <div className="mr-auto">
          <h2 className="text-xl leading-tight tracking-[-0.03em]">
            Ask about this report
          </h2>
        </div>
        <AnswerStyleControl />
      </header>

      <p role="status" className="sr-only">
        {announcement(turns.at(-1))}
      </p>

      <div
        ref={scrollRef}
        className="flex min-h-56 flex-1 flex-col gap-5 overflow-y-auto p-4 lg:max-h-[58vh]"
      >
        {turns.length === 0 ? (
          <div className="flex flex-col gap-3">
            <p className="text-muted-foreground text-sm text-pretty">
              Answers come only from this document, and cite the page they came
              from.
            </p>
            <div className="divide-foreground/10 border-foreground/10 flex flex-col divide-y overflow-hidden rounded-[10px] border">
              {SUGGESTIONS.map((suggestion, index) => (
                <button
                  key={suggestion}
                  type="button"
                  disabled={!search}
                  onClick={() => {
                    // The suggestions go away once one is asked, so the
                    // reader carries on from the question box.
                    inputRef.current?.focus();
                    send(suggestion);
                  }}
                  className={cn(
                    "group/item hover:bg-foreground/[0.04] focus-visible:ring-ring/70 flex items-center gap-3 px-3 py-2.5 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-inset disabled:opacity-50",
                    RISE_IN,
                  )}
                  style={cascade(index, 120)}
                >
                  <span aria-hidden className="eyebrow tabular-nums">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="flex-1">{suggestion}</span>
                  <ArrowRight
                    className={cn("text-muted-foreground", HOVER_ARROW)}
                  />
                </button>
              ))}
            </div>
          </div>
        ) : (
          turns.map((turn) => (
            <article
              key={turn.id}
              aria-busy={turn.status === "streaming"}
              className="motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-2 flex flex-col gap-2 motion-safe:duration-300"
            >
              <p className="slab max-w-[85%] self-end rounded-[12px] rounded-br-[4px] px-3 py-2 text-sm">
                {turn.question}
              </p>
              {turn.answer.length > 0 ? (
                <div className="flex gap-2.5 text-sm leading-relaxed">
                  <Logo className="text-foreground mt-1 size-3.5 shrink-0" />
                  <div
                    className="min-w-0 flex-1"
                    lang={turn.language}
                    dir={RIGHT_TO_LEFT.has(turn.language) ? "rtl" : undefined}
                  >
                    <AnswerText
                      text={turn.answer}
                      onJump={onJump}
                      trailing={
                        turn.status === "streaming" ? (
                          <span
                            aria-hidden
                            className="bg-foreground/60 ml-0.5 inline-block h-[1em] w-0.5 translate-y-[0.15em] motion-safe:animate-[caret-blink_1s_steps(1)_infinite]"
                          />
                        ) : null
                      }
                    />
                  </div>
                </div>
              ) : null}

              {turn.status === "streaming" && turn.answer.length === 0 ? (
                <Typing />
              ) : null}

              {turn.status === "stopped" ? (
                <p className="text-muted-foreground text-xs">Stopped.</p>
              ) : null}

              {turn.status === "error" ? (
                <p className="text-destructive text-sm" role="alert">
                  {turn.error}
                </p>
              ) : null}

              {turn.status === "done" && turn.answerId ? (
                <AnswerFeedback answerId={turn.answerId} />
              ) : null}
            </article>
          ))
        )}
      </div>

      <form
        className="border-foreground/10 border-t p-3"
        onSubmit={(event) => {
          event.preventDefault();
          const question = draft.trim();
          if (question) send(question);
        }}
      >
        <div className="paper-field flex items-center gap-2 py-1.5 pr-1.5 pl-3">
          <input
            ref={inputRef}
            value={draft}
            maxLength={MAX_QUESTION_CHARS}
            // Only off before the report is read. While an answer is on its
            // way the box stays usable, so focus is never thrown out of it.
            disabled={!search}
            onChange={(event) => setDraft(event.target.value)}
            placeholder={search ? "Ask a question" : "Open a report first"}
            aria-label="Ask a question about this report"
            className="placeholder:text-muted-foreground min-w-0 flex-1 bg-transparent py-1 text-sm outline-none disabled:cursor-not-allowed"
          />
          {/* One button that changes job, rather than two that swap, so a
              keyboard user pressing it never loses their place. */}
          <Button
            type={busy ? "button" : "submit"}
            size="icon-sm"
            className="home-cta rounded-[7px] aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
            aria-disabled={busy ? undefined : !canSend}
            aria-label={busy ? "Stop answer" : "Send question"}
            onClick={busy ? stop : undefined}
          >
            {busy ? (
              <Square className="size-3 fill-current" />
            ) : (
              <ArrowUp className="group-hover/button:-translate-y-0.5" />
            )}
          </Button>
        </div>
      </form>
    </section>
  );
}
