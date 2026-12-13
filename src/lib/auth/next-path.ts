/**
 * Where to send someone after they sign in. Only a path on this site is
 * accepted, so a link like /sign-in?next=https://evil.example can't be used to
 * bounce a reader off to another website.
 */
export function safeNextPath(next: unknown, fallback = "/account"): string {
  if (typeof next !== "string") return fallback;
  if (!next.startsWith("/") || next.startsWith("//") || next.includes("\\")) {
    return fallback;
  }
  try {
    const url = new URL(next, "https://clairo.invalid");
    return url.origin === "https://clairo.invalid"
      ? `${url.pathname}${url.search}${url.hash}`
      : fallback;
  } catch {
    return fallback;
  }
}
