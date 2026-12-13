# Gemini is overloaded

Google's free tier Gemini models are often busy at peak times and answer with
HTTP 503 ("high demand" or "overloaded"). This is the most common AI failure,
so check it first whenever answers stop working.

## How it shows up

- **Readers** see "The AI model is busy right now. Wait a minute and try
  again." in the chat or the explain popover. Reading, OCR, search and lab
  results keep working, because none of them need a model.
- **Server logs** (Vercel, Logs) show lines like:

  ```
  [ai] google/gemini-3.7-flash stream failed. ... (status 503): The AI model is busy right now. ...
  [ai] google/gemini-3.7-flash failed, trying bedrock/us.anthropic.claude-haiku-4-5-20251001-v1:0
  ```

  The first line comes from `describeForLogs` in `src/lib/ai/failure.ts`,
  which keeps error names and status codes but never the provider's error
  body. The second means a backup model took over.

- **`/admin`** shows a higher "Failed or busy" share, a higher failure rate
  for the Gemini model, and more fallbacks per day. A Gemini 503 is recorded
  in the usage ledger with the outcome `error`; the `busy` outcome is used
  when the AWS kill switch refuses a call.

How the message is chosen: `describeAiFailure` in `src/lib/ai/failure.ts`
looks through the whole error chain for a 503 status or the words "high
demand" or "overloaded", and returns the busy message with status 502.

## Slow rather than failing

On the free tier the full Flash models often sit in a queue for most of a
minute before they say anything, without ever returning an error. That is why
`AI_CHAT_MODEL` defaults to the Flash Lite models, which start in about a
second. Each task in `src/lib/ai/tasks.ts` has a `firstWordMs`: a model that
says nothing by then is stopped, and the next one in the list gets its turn.
The log line reads `First word timeout of 6000ms exceeded`. The last model
gets three times as long, then the reader is told to try again.

`/admin` shows the median time to the first word per model. If it creeps
past a couple of seconds, the model at the front of the list is the one to
change.

## What to do

1. **Make sure it really is Gemini.** Look for `status 503` in the logs. A
   429 means a rate limit or quota instead, and a 401 or 403 means the key
   was rejected (see [a leaked secret](leaked-secret.md) if it was rotated).
2. **Check the backup chain.** `AI_CHAT_MODEL` is a comma separated list, tried
   in order. Production should have a backup after Gemini:

   ```bash
   vercel env ls production
   ```

   The value should look like
   `google/gemini-3.5-flash-lite,bedrock/us.anthropic.claude-haiku-4-5-20251001-v1:0`.
   A backup also needs `AWS_ROLE_ARN`, or it is skipped silently.

3. **If there is no backup, add one.** Remove and re-add the variable, then
   redeploy so the new value is read:

   ```bash
   vercel env rm AI_CHAT_MODEL production
   vercel env add AI_CHAT_MODEL production
   vercel redeploy <production deployment url>
   ```

4. **If the backup is failing too,** check whether the AWS kill switch has
   tripped (see [AWS budget kill switch](aws-budget-kill-switch.md)). When it
   has, the reader sees "Cloud AI is paused until next month" and the AI
   features hide themselves.
5. **Otherwise, wait.** Overloads usually pass within minutes. A backup is
   only tried before the first word of an answer arrives, so an answer that
   breaks off halfway shows the part that arrived and an error, and the
   reader can ask again.

## Afterwards

Look at the per model failure rate on `/admin` over the next day. If Gemini
overloads are frequent, consider putting a different Gemini model first, or
moving to a paid tier, rather than leaning on the paid backup.
