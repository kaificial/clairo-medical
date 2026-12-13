"use client";

import { useSyncExternalStore } from "react";

import {
  answerStyleSchema,
  DEFAULT_STYLE,
  type AnswerStyle,
} from "@/lib/ai/style";

const KEY = "clairo:answer-style";
const CHANGED = "clairo:answer-style-changed";

let cachedRaw: string | null = null;
let cachedStyle: AnswerStyle = DEFAULT_STYLE;
// Set when the browser refuses to save the choice, so it still applies until
// the page closes instead of falling back to the old or default style.
let unsaved: AnswerStyle | null = null;

/**
 * The reader's choice lives in this browser only. Storage can be missing or
 * blocked (a private window, say), so anything unreadable falls back to the
 * default instead of failing.
 */
function read(): AnswerStyle {
  if (unsaved) return unsaved;
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(KEY);
  } catch {
    return DEFAULT_STYLE;
  }
  if (raw === cachedRaw) return cachedStyle;
  cachedRaw = raw;
  try {
    const parsed = answerStyleSchema.safeParse(JSON.parse(raw ?? "{}"));
    cachedStyle = parsed.success ? parsed.data : DEFAULT_STYLE;
  } catch {
    cachedStyle = DEFAULT_STYLE;
  }
  return cachedStyle;
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGED, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGED, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function useAnswerStyle(): [AnswerStyle, (next: AnswerStyle) => void] {
  const style = useSyncExternalStore(subscribe, read, () => DEFAULT_STYLE);

  function set(next: AnswerStyle) {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(next));
      unsaved = null;
    } catch {
      unsaved = next;
    }
    window.dispatchEvent(new Event(CHANGED));
  }

  return [style, set];
}
