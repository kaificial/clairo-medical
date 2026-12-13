import type { ActionItem } from "./types";

const CRLF = "\r\n";
const MAX_LINE_OCTETS = 75;

/** Calendar text needs these characters escaped, per RFC 5545. */
function escapeText(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/**
 * Long lines must be folded at 75 bytes, with each extra line starting with a
 * space. Counting bytes rather than characters keeps accented letters whole.
 */
function fold(line: string): string {
  const encoder = new TextEncoder();
  const parts: string[] = [];
  let current = "";
  let octets = 0;

  for (const character of line) {
    const size = encoder.encode(character).length;
    const limit = parts.length === 0 ? MAX_LINE_OCTETS : MAX_LINE_OCTETS - 1;
    if (octets + size > limit) {
      parts.push(current);
      current = "";
      octets = 0;
    }
    current += character;
    octets += size;
  }
  parts.push(current);
  return parts.join(`${CRLF} `);
}

function compactDate(isoDate: string): string {
  return isoDate.replace(/-/g, "");
}

function nextDay(isoDate: string): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

function stamp(now: Date): string {
  return `${now.toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`;
}

function describe(item: ActionItem, reportTitle: string): string {
  const window =
    item.due && item.due.from !== item.due.to
      ? ` Due between ${item.due.from} and ${item.due.to}.`
      : "";
  return `"${item.quote}" (page ${item.page} of ${reportTitle}).${window} Check the timing with your care team.`;
}

/**
 * A calendar file the reader can open in any calendar app, so reminders come
 * from their own calendar and nothing is stored on our side. Only items with a
 * due date become events; each is an all-day event on the first day of its
 * window, with a reminder that morning.
 */
export function buildCalendar(
  items: readonly ActionItem[],
  { reportTitle, now = new Date() }: { reportTitle: string; now?: Date },
): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Clairo//Next steps//EN",
    "CALSCALE:GREGORIAN",
  ];

  items.forEach((item, index) => {
    if (!item.due) return;
    lines.push(
      "BEGIN:VEVENT",
      `UID:${compactDate(item.due.from)}-${index}-${stamp(now)}@clairo`,
      `DTSTAMP:${stamp(now)}`,
      `DTSTART;VALUE=DATE:${compactDate(item.due.from)}`,
      `DTEND;VALUE=DATE:${compactDate(nextDay(item.due.from))}`,
      `SUMMARY:${escapeText(item.action)}`,
      `DESCRIPTION:${escapeText(describe(item, reportTitle))}`,
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      `DESCRIPTION:${escapeText(item.action)}`,
      "TRIGGER:PT9H",
      "END:VALARM",
      "END:VEVENT",
    );
  });

  lines.push("END:VCALENDAR");
  return lines.map(fold).join(CRLF) + CRLF;
}
