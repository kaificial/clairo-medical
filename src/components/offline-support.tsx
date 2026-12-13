"use client";

import { useEffect } from "react";

/**
 * Registers the service worker, in production only, so development never
 * serves yesterday's code from a cache. It waits until the page has loaded
 * and the browser is idle: installing the worker downloads the offline pages,
 * and doing that straight away can hold up the reader's first click.
 */
export function OfflineSupport() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;

    let cancel = () => {};
    const register = () => {
      const start = () =>
        navigator.serviceWorker.register("/sw.js").catch(() => {
          // Offline support is a bonus. The site works the same without it.
        });
      // Not every browser has requestIdleCallback.
      if (typeof window.requestIdleCallback === "function") {
        const id = window.requestIdleCallback(start, { timeout: 5_000 });
        cancel = () => window.cancelIdleCallback(id);
      } else {
        const id = setTimeout(start, 2_000);
        cancel = () => clearTimeout(id);
      }
    };

    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });

    return () => {
      window.removeEventListener("load", register);
      cancel();
    };
  }, []);
  return null;
}
