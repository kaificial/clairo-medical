/**
 * Tells security researchers how to report a problem (RFC 9116). Reports go
 * to GitHub's private vulnerability reporting, not a public issue.
 */
export function GET(): Response {
  const body = [
    "Contact: https://github.com/kaificial/clairo-medical/security/advisories/new",
    "Expires: 2027-10-23T00:00:00.000Z",
    "Preferred-Languages: en",
    "Policy: https://github.com/kaificial/clairo-medical/blob/main/SECURITY.md",
    "",
  ].join("\n");

  return new Response(body, {
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}

export const dynamic = "force-static";
