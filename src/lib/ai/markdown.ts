/**
 * Just enough Markdown to lay out a model's answer: paragraphs, lists, small
 * headings, bold and italic. Anything else stays as text, and half finished
 * markup from a streaming answer simply shows as typed until it closes.
 */
export type Block =
  | { kind: "paragraph"; text: string }
  | { kind: "heading"; text: string }
  | { kind: "list"; ordered: boolean; items: string[] };

export type Inline = { kind: "text" | "bold" | "italic"; text: string };

const BULLET = /^\s*[-*+•]\s+(.*)$/;
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;
const HEADING = /^\s*#{1,6}\s+(.*)$/;
const EMPHASIS = /\*\*(.+?)\*\*|\*(?!\s)(.+?)\*/g;

export function parseBlocks(answer: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];

  function closeParagraph() {
    if (paragraph.length > 0) {
      blocks.push({ kind: "paragraph", text: paragraph.join(" ") });
      paragraph = [];
    }
  }

  for (const line of answer.split(/\r?\n/)) {
    const bullet = BULLET.exec(line);
    const numbered = bullet ? null : NUMBERED.exec(line);
    const heading = HEADING.exec(line);

    if (bullet || numbered) {
      closeParagraph();
      const ordered = numbered !== null;
      const item = (bullet ?? numbered)?.[1] ?? "";
      const last = blocks.at(-1);
      if (last?.kind === "list" && last.ordered === ordered) {
        last.items.push(item);
      } else {
        blocks.push({ kind: "list", ordered, items: [item] });
      }
    } else if (heading) {
      closeParagraph();
      blocks.push({ kind: "heading", text: heading[1] ?? "" });
    } else if (line.trim() === "") {
      closeParagraph();
    } else {
      const last = blocks.at(-1);
      if (
        paragraph.length === 0 &&
        last?.kind === "list" &&
        /^\s+/.test(line)
      ) {
        last.items[last.items.length - 1] += ` ${line.trim()}`;
      } else {
        paragraph.push(line.trim());
      }
    }
  }

  closeParagraph();
  return blocks;
}

export function parseInline(text: string): Inline[] {
  const parts: Inline[] = [];
  let cursor = 0;

  for (const match of text.matchAll(EMPHASIS)) {
    const start = match.index;
    if (start > cursor) {
      parts.push({ kind: "text", text: text.slice(cursor, start) });
    }
    parts.push(
      match[1] !== undefined
        ? { kind: "bold", text: match[1] }
        : { kind: "italic", text: match[2] ?? "" },
    );
    cursor = start + match[0].length;
  }

  if (cursor < text.length) {
    parts.push({ kind: "text", text: text.slice(cursor) });
  }

  return parts;
}
