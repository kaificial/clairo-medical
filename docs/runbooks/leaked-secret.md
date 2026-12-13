# A secret leaked

If any key, token or secret has been pasted somewhere public, committed, or
might have been seen by someone who shouldn't have it, rotate it. Treat
"might have leaked" as "leaked". Rotating is cheap; finding out later is not.

Secrets live only in Vercel's environment variables (and in your own
`.env.local`, which git ignores). AWS has no stored keys at all: Vercel and
GitHub borrow AWS roles through OIDC.

## General steps

1. **Make a new value** at the provider (see the table below).
2. **Replace it in Vercel** for every environment that uses it:

   ```bash
   vercel env rm NAME production
   vercel env add NAME production
   ```

   Repeat for `preview` and `development` if the variable is set there.

3. **Redeploy**, because a running deployment keeps the old value:

   ```bash
   vercel redeploy <production deployment url>
   ```

4. **Revoke the old value** at the provider, once the new deployment is live.
5. **Update `.env.local`** on your own machine if you use the same value.
6. **If it was committed to git,** rotating is what matters. Rewriting history
   does not unpublish something that was already pushed.

## Per secret

| Secret                                              | Where to make a new one                                  | What rotating does                                                                                                                          |
| --------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `BETTER_AUTH_SECRET`                                | `openssl rand -base64 32`                                | **Signs everyone out**, because existing session cookies no longer verify. Saved data is untouched; readers sign in again.                  |
| `GOOGLE_CLIENT_SECRET`                              | Google Cloud console, the OAuth client, add a new secret | Sign-in with Google keeps working once the new one is deployed. Delete the old secret afterwards.                                           |
| `GITHUB_CLIENT_SECRET`                              | GitHub, Settings, Developer settings, the OAuth app      | Same as Google.                                                                                                                             |
| `CRON_SECRET`                                       | Any random string of 16 or more characters               | Vercel Cron picks up the new value on the next deploy. An old value can only trigger the cleanup job, which is harmless, but rotate anyway. |
| `UPSTASH_REDIS_REST_TOKEN` (or `KV_REST_API_TOKEN`) | Upstash console, the database, reset the token           | Until redeployed, rate limits fall back to memory (see [Neon or Upstash down](database-or-redis-down.md)).                                  |
| `DATABASE_URL`                                      | Neon console, the role, reset the password               | Accounts are unavailable until redeployed with the new URL. This one matters most: it can read every saved report.                          |
| `DATABASE_URL_PRODUCTION` (GitHub secret)           | Same Neon password reset as `DATABASE_URL`               | Used only by the production migrations job. Update the GitHub repository secret whenever the Neon password changes.                         |
| `GOOGLE_GENERATIVE_AI_API_KEY`                      | Google AI Studio, API keys                               | AI features fail with "rejected this app's credentials" until redeployed.                                                                   |
| `SENTRY_AUTH_TOKEN`                                 | Sentry, settings, auth tokens                            | Only affects source map upload during builds.                                                                                               |
| `VERCEL_AUTOMATION_BYPASS_SECRET` (GitHub secret)   | Vercel, project settings, Deployment Protection          | Update the GitHub repository secret too, or the deployed site tests can't open previews.                                                    |

`NEXT_PUBLIC_SENTRY_DSN` is not a secret: it ships to every browser by design.
At worst someone could send fake error reports, so rotate it only if that
starts happening.

## Afterwards

Check the provider's logs for use of the old value between the leak and the
rotation. For `DATABASE_URL`, check Neon's activity for unexpected
connections. If saved data may have been read, say so publicly; readers
trusted Clairo with their reports.
