"use client";

import type { ReactNode } from "react";

import { parseCitations } from "@/lib/ai/citations";
import { parseBlocks, parseInline } from "@/lib/ai/markdown";

type Jump = (page: number) => void;

function Cited({ text, onJump }: { text: string; onJump: Jump }) {
  return (
    <>
      {parseCitations(text).map((part, index) =>
        part.kind === "citation" ? (
          <button
            key={`${part.page}-${index}`}
            type="button"
            // Starts with the visible "p.2", so voice control users can say
            // what they see, then says where it goes.
            aria-label={`p.${part.page}, go to page ${part.page}`}
            onClick={() => onJump(part.page)}
            className="text-foreground hover:bg-highlight hover:text-highlight-foreground hover:border-highlight focus-visible:ring-ring/70 mx-0.5 inline-block rounded border px-1 align-baseline font-mono text-[0.7rem] transition-[background-color,color,border-color,translate] duration-200 outline-none hover:-translate-y-px focus-visible:ring-2 active:translate-y-0"
          >
            p.{part.page}
          </button>
        ) : (
          <span key={index}>{part.text}</span>
        ),
      )}
    </>
  );
}

function Line({ text, onJump }: { text: string; onJump: Jump }) {
  return (
    <>
      {parseInline(text).map((part, index) => {
        const content = <Cited text={part.text} onJump={onJump} />;
        if (part.kind === "bold") {
          return (
            <strong key={index} className="text-foreground font-semibold">
              {content}
            </strong>
          );
        }
        if (part.kind === "italic") return <em key={index}>{content}</em>;
        return <span key={index}>{content}</span>;
      })}
    </>
  );
}

/**
 * Shows an answer laid out from its Markdown, with every [p.N] citation turned
 * into a small button. Clicking one jumps the viewer to that page, so the
 * reader can check the claim against their own report.
 */
export function AnswerText({
  text,
  onJump,
  trailing,
}: {
  text: string;
  onJump: Jump;
  /** Shown at the end of the last block, such as a typing caret. */
  trailing?: ReactNode;
}) {
  const blocks = parseBlocks(text);

  return (
    <div className="flex flex-col gap-2">
      {blocks.map((block, index) => {
        const tail = index === blocks.length - 1 ? trailing : null;

        if (block.kind === "heading") {
          return (
            <p key={index} className="text-foreground font-semibold">
              <Line text={block.text} onJump={onJump} />
              {tail}
            </p>
          );
        }

        if (block.kind === "list") {
          const List = block.ordered ? "ol" : "ul";
          return (
            <List
              key={index}
              className={
                block.ordered
                  ? "flex list-decimal flex-col gap-1 pl-5"
                  : "flex list-disc flex-col gap-1 pl-5"
              }
            >
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex}>
                  <Line text={item} onJump={onJump} />
                  {itemIndex === block.items.length - 1 ? tail : null}
                </li>
              ))}
            </List>
          );
        }

        return (
          <p key={index}>
            <Line text={block.text} onJump={onJump} />
            {tail}
          </p>
        );
      })}
    </div>
  );
}
