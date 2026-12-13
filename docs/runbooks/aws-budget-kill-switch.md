# The AWS budget kill switch tripped

AWS has a $10 monthly budget for Clairo. Once $8 has actually been spent,
AWS Budgets attaches a deny policy (`clairo-app-kill-switch`) to the
website's AWS role, which blocks every Bedrock call until the next month
starts. This is working as designed: it is the thing that stops a surprise
bill. The full description is in [`infra/README.md`](../../infra/README.md)
and `infra/modules/kill-switch/main.tf`.

## How it shows up

- **Email.** Budget alerts go out at $1, $5 and $10, and when the month is
  forecast to go over.
- **Readers** mostly notice nothing, because Gemini answers first and Bedrock
  is only the backup. If Gemini also fails, the reader sees "Cloud AI is
  paused until next month to stay within this app's budget." That error
  returns HTTP 503, which tells the browser to hide the AI features rather
  than show an error.
- **Logs** show `explicit deny` failures for the `bedrock/...` model.
- **`/admin`** shows the outcome `busy` for those calls.

## What to do

1. **Find out why the spend happened.** Open `/admin` and look at calls and
   estimated cost per day and per model. A sudden jump with one or a few
   users suggests abuse; check that Redis is configured, since without it the
   rate limits and the 300,000 token daily budget are per instance or off
   (see [Neon or Upstash down](database-or-redis-down.md)).
2. **In most cases, leave it.** AWS removes the policy by itself at the start
   of the next month. Reading, search, lab results and Gemini answers all keep
   working.
3. **Only if the spend was expected and you want Bedrock back now:** raise
   the budget first, through Terraform, as described in `infra/README.md`
   (open a pull request that changes the budget, approve the apply). Then
   detach the policy from the role by hand, from a signed-in admin session:

   ```bash
   terraform -chdir=infra/envs/prod output kill_switch_policy_arn
   aws iam detach-role-policy --role-name <the website role> --policy-arn <that arn>
   ```

   Never detach it without raising the budget, or it will simply trip again.

## Afterwards

Write down what caused the spend. If it was abuse, consider tightening the
limits in `src/lib/guard.ts` or the token budget in
`src/lib/redis/token-budget.ts`.
