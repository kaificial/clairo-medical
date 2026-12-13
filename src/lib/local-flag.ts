/**
 * A yes or no setting kept in this browser, such as "tips closed". Storage can
 * be blocked (some private windows do this), so when saving fails the value is
 * held in memory instead and still applies until the page is left.
 */
export function localFlag(key: string) {
  const changed = `${key}:changed`;
  let unsaved: boolean | null = null;

  function get(): boolean {
    if (unsaved !== null) return unsaved;
    try {
      return window.localStorage.getItem(key) === "1";
    } catch {
      return false;
    }
  }

  function set(on: boolean): void {
    try {
      if (on) window.localStorage.setItem(key, "1");
      else window.localStorage.removeItem(key);
      unsaved = null;
    } catch {
      unsaved = on;
    }
    window.dispatchEvent(new Event(changed));
  }

  /** Calls `onChange` after every `set`. Returns the way to stop. */
  function subscribe(onChange: () => void) {
    window.addEventListener(changed, onChange);
    return () => window.removeEventListener(changed, onChange);
  }

  return { get, set, subscribe };
}
