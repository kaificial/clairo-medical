# 10. Next steps: rules first, the model only adds, dates in code

- Status: accepted
- Date: 2026-12-10

## Context

Reports end with what should happen next: a repeat scan in 6 to 12 months, a
referral, a medicine to stop. Studies put the share of recommended follow-ups
that actually happen at roughly a fifth to a half. Turning those sentences
into dated reminders is useful, but a wrong date or an invented step is worse
than none. A model is good at summarising "Stop lisinopril" out of a dense
medication list, and bad at date arithmetic and at not inventing things.

## Decision

- Rules on the device find the sentences that ask for something
  (`src/lib/actions/cues.ts`). They skip negations ("no follow-up is
  needed"), conditional urgency ("if the pain returns"), section labels and
  over-long run-together text. This works with no AI key.
- The AI read is optional and only adds. It is sent the passages the rules
  picked, not the report, and returns words copied from them
  (`src/lib/ai/action-extraction.ts`). An item is kept only if its quote is
  on its page and its drug and timing sit inside the quote
  (`src/lib/actions/ground.ts`). Rule and model items for the same sentence
  are merged, and the rules' items are never dropped (`merge.ts`).
- Due windows are computed in code from the report's own date and the
  sentence's wording (`interval.ts`), never by the model. Durations such as
  "for 7 days" or "3 weeks ago" are not deadlines.
- The calendar file and visit brief are made in the browser. A saved report
  keeps its steps in `action_item`, so the account can list what is overdue;
  the reader ticks them off.

## Consequences

- With no key, medicine changes are missed (all of the rules' misses in the
  eval). With a key, the reader presses one button to add them.
- A report with no date gives undated steps, shown with the report's own
  timing words instead of a guessed date.
- The wording on screen and in the brief never advises: it repeats the
  report and says to check timing with the care team.
- New cue words need a fixture in `cues.test.ts` and, if they change what is
  found, a case in `evals/corpus/actions.ts`.
