# 5. Gemini first, with Claude on Bedrock as a paid backup

- Status: accepted
- Date: 2026-10-23

## Context

The AI features need a fast, cheap model for chat, definitions and lab
extraction. Google's Gemini API has a free tier that covers a personal
project's traffic, but free tier models are often overloaded (HTTP 503) at
busy times. A paid model is reliable but costs money on every call.

## Decision

- `AI_CHAT_MODEL` takes a comma separated chain of `provider/model` ids. The
  first answers; the rest are backups, tried in order
  (`src/lib/ai/fallback.ts`).
- Production runs `google/gemini-3.7-flash` first and Claude Haiku 4.5 on
  Amazon Bedrock second.
- A backup only gets a turn before the first word of an answer arrives.
  Switching models halfway would glue two unrelated answers together, so a
  failure midway ends the stream with an error the reader can read.
- With a backup waiting, the first model is not retried. Without one, it gets
  two retries.
- Vercel reaches Bedrock by borrowing an AWS role through OIDC (a short lived
  signed login), so no AWS keys are stored anywhere.
- A model whose provider the server can't sign in to is skipped, so the same
  setting works on a laptop with only a Google key.

## Consequences

- Most answers cost nothing. The backup is paid per use, and is capped by the
  AWS budget and kill switch in [`infra/`](../../infra/README.md): once $8 has
  been spent in a month, AWS blocks the site's Bedrock calls until the next
  month.
- The usage ledger records which model answered and whether it was a fallback,
  and `/admin` shows failure rates per model.
- On Google's free tier, submitted content may be used to improve Google's
  products. The privacy page and README say so, and a paid tier changes it.
- The two models write a little differently. Both get the same prompts and the
  same citation rules.
