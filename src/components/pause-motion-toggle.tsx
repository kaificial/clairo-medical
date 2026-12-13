"use client";

import { Pause, Play } from "lucide-react";

import { setMotionPaused, useMotionPaused } from "@/lib/motion";

/**
 * Stops the moving pictures on every page, for anyone who finds them
 * distracting but hasn't asked their system for less motion. Remembered on
 * this device.
 */
export function PauseMotionToggle() {
  const paused = useMotionPaused();

  return (
    <button
      type="button"
      aria-pressed={paused}
      onClick={() => setMotionPaused(!paused)}
      className="site-link focus-visible:ring-ring/70 inline-flex items-center gap-1.5 outline-none focus-visible:ring-[3px]"
    >
      {paused ? (
        <Play aria-hidden className="size-3" />
      ) : (
        <Pause aria-hidden className="size-3" />
      )}
      Pause animations
    </button>
  );
}
