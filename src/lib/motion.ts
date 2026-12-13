import { useSyncExternalStore } from "react";

import { localFlag } from "@/lib/local-flag";

const REDUCE = "(prefers-reduced-motion: reduce)";

const paused = localFlag("clairo:motion-paused");

/** Whether the reader paused the moving pictures with the footer switch. */
export const motionPaused = paused.get;

export const setMotionPaused = paused.set;

/** The footer switch's state, for React. Off on the server. */
export function useMotionPaused(): boolean {
  return useSyncExternalStore(paused.subscribe, paused.get, () => false);
}

/**
 * Whether the moving pictures should hold still: the reader asked their system
 * for less motion, or paused them on this site. It has the same shape as the
 * media query the animations used before, so they can swap one for the other:
 * read `matches`, and listen for "change".
 */
export function motionStill() {
  const query = window.matchMedia(REDUCE);
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((listener) => listener());
  let stopPaused = () => {};

  return {
    get matches() {
      return query.matches || motionPaused();
    },
    addEventListener(_type: "change", listener: () => void) {
      if (listeners.size === 0) {
        query.addEventListener("change", notify);
        stopPaused = paused.subscribe(notify);
      }
      listeners.add(listener);
    },
    removeEventListener(_type: "change", listener: () => void) {
      listeners.delete(listener);
      if (listeners.size === 0) {
        query.removeEventListener("change", notify);
        stopPaused();
      }
    },
  };
}
