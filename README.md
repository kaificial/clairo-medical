<p align="center">
  <img src="docs/readme/banner.svg" alt="Clairo: your medical report, in plain language" width="100%">
</p>

<p align="center">
  <a href="https://github.com/kaificial/clairo-medical/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/kaificial/clairo-medical/actions/workflows/ci.yml/badge.svg"></a>
  <img alt="Next.js 16" src="https://img.shields.io/badge/Next.js-16-111?logo=nextdotjs&logoColor=white">
  <img alt="React 19" src="https://img.shields.io/badge/React-19-149eca?logo=react&logoColor=white">
  <img alt="TypeScript strict" src="https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white">
  <img alt="AI SDK" src="https://img.shields.io/badge/AI_SDK-v7-111?logo=vercel&logoColor=white">
  <img alt="transformers.js" src="https://img.shields.io/badge/transformers.js-on_device-ffcc4d?logo=huggingface&logoColor=black">
  <img alt="Postgres with pgvector" src="https://img.shields.io/badge/Postgres-pgvector-4169e1?logo=postgresql&logoColor=white">
  <img alt="Vitest" src="https://img.shields.io/badge/unit-Vitest-6e9f18?logo=vitest&logoColor=white">
  <img alt="Playwright" src="https://img.shields.io/badge/e2e-Playwright-2ead33?logo=playwright&logoColor=white">
  <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-111">
</p>

https://github.com/user-attachments/assets/c7b031cc-5b32-4d02-aa80-1466212cb2e2

<p align="center">
  <a href="#what-it-does">What it does</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#evaluation">Evaluation</a> ·
  <a href="#how-lab-results-are-read">Lab results</a> ·
  <a href="#how-a-question-is-answered">Grounded answers</a> ·
  <a href="#engineering">Engineering</a> ·
  <a href="#run-it-locally">Run it</a> ·
  <a href="#operations">Operations</a> ·
  <a href="#privacy">Privacy</a> ·
  <a href="#roadmap">Roadmap</a>
</p>

Clairo turns a lab, imaging, or discharge **PDF** into something a patient can
actually read. It pulls the lab results out of the report and shows which ones
are out of range, explains any term you highlight, and answers questions with a
citation to the page every claim came from.

The PDF is opened, read, indexed, and checked **in your browser**, scanned pages
included. Semantic search runs on the device too. The server never receives the
file, only the handful of passages a question needs, and only when the reader
asks for something that needs a language model.

Signing in is optional. A reader who wants to keep a report can save it to an
account, which stores what was read from it (never the PDF) so results can be
followed from one report to the next.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/viewer-dark.webp">
    <img alt="The Clairo viewer: a discharge summary on the left, and a Lab results panel on the right showing ALT 90 IU/L as high, down from 1001, with a range gauge" src="docs/readme/viewer-light.webp" width="100%">
  </picture>
</p>

> [!IMPORTANT]
> Clairo helps you understand your document. It is not a medical device, does
> not give a diagnosis, and does not replace your doctor.

## What it does

|                                    |                                                                                                                                                                                                                                                                                                         |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Lab results, called out**        | Results are read from the report's tables on your device, grouped into trends when a test repeats ("was 1001 IU/L on 8 Oct"), and set against a range on a small gauge. Out of range tests sort to the top. Select one to jump to its page.                                                             |
| **Scanned reports**                | A page with no text layer is detected and offered to on-device OCR. The recognised text flows through the same pipeline, so a faxed lab panel still yields lab results, search and answers.                                                                                                             |
| **Search that understands**        | Keyword search is instant. Turn on semantic search and a 23 MB sentence model runs in a Web Worker, in your browser, fused with keywords and section routing. Nothing is sent. The cloud embedding model remains an option.                                                                             |
| **Highlight to explain**           | Select any word or phrase in the PDF for a one or two sentence definition in plain language, anchored beside the highlight, with a page citation when the term appears in your report.                                                                                                                  |
| **Next steps**                     | Follow-ups, referrals and when to get help, each with the sentence it came from and its page. Due dates are worked out in code from the report date ("in 6 to 12 months" becomes a window), never by a model. Add them to a calendar (`.ics`), print a visit brief, or, signed in, see what is overdue. |
| **Ask with citations**             | Ask "what is out of the normal range?" or "what should I ask my doctor?". Answers come only from your document, and every `[p.2]` is a button that jumps to that page. Each answer can be rated with a thumbs up or down.                                                                               |
| **Reading level and language**     | Answers can be written simpler or more detailed, and in one of ten languages. Test names, numbers, units and `[p.N]` citations are kept exactly as the report prints them, so every citation still jumps to the right page.                                                                             |
| **Accounts and saved reports**     | Sign in with Google or GitHub to save a report: its lab results, next steps, text passages and search vectors made on your device. The lab panel then shows the latest reading from your other saved reports, and your account page searches all of them at once. The PDF itself is never stored.       |
| **Works without a key or account** | With no AI key configured, the reader, OCR, lab results, and keyword and on-device semantic search all still work. Chat, explain and AI extraction are simply hidden. Without a database, there is no sign-in button and nothing is saved.                                                              |
| **Opens offline**                  | Clairo can be added to a home screen. A small service worker keeps the app's pages and the sample report, so the reader opens without a connection.                                                                                                                                                     |

Try it without a file: **Try the example** on the landing page opens a sample
discharge summary at `/viewer?example=1`.

## Design decisions

These are the choices the rest of the code follows. The longer reasoning for
the big ones lives in [`docs/adr/`](docs/adr/README.md) (architecture decision
records: one short page per decision, with what we gave up).

1. **The model never decides what is abnormal.** Status comes from code, in a
   fixed order: the report's own flag, then the range printed beside the
   result, then a broad adult range, and only when the units match exactly. A
   model can help find results. It cannot grade them.
2. **Everything a model says is checked against the source.** Chat and
   definitions must cite pages, and citations render as page jumps, so a
   reader can check every claim. Lab rows a model extracts are dropped unless
   the test name and the value both appear on the page it cited.
3. **The document stays where it is.** Extraction, OCR, chunking, the BM25
   index, sentence embeddings, the vector store (IndexedDB) and retrieval all
   run in the browser. For reading and asking, the server is stateless: it
   receives a question and a few passages, never a file.
4. **Saved data is opt in, and never the PDF.** Nothing is stored because a
   file was opened. Saving happens only when a signed-in reader presses
   **Save to my account** and confirms a dialog that lists what will be sent.
   The vectors are made on the device, the file is recognised by a SHA-256
   hash (a one way fingerprint) of its contents, and the reader chooses the
   name it is saved under. Every saved thing can be downloaded or deleted
   from the account page.
5. **One reader can never see another reader's data.** Every saved row
   carries its owner's id, and one module ([`src/lib/db/reports.ts`](src/lib/db/reports.ts))
   is the only code that touches those tables. Each of its functions takes the
   user id first and puts it in every query, and the database tests check
   that for each function.
6. **Monitoring that never sees report text.** The usage ledger has no column
   for a question, a passage or an answer. Error reports have request bodies,
   cookies, query strings, breadcrumbs and any message that could quote a
   report removed before they leave. Page view analytics drop the query
   string. Logs carry error names and status codes, not provider error bodies.
7. **Measured, not guessed.** Retrieval strategies, the embedding model, and
   the lab parser are compared on a labelled corpus by `pnpm eval`, in CI. The
   model the app ships was chosen by that table, and section routing and two
   parser fixes came straight from its misses. Generated answers have their
   own eval for citation accuracy and faithfulness.
8. **Every spend is deliberate.** Nothing is embedded, recognised or sent just
   because a file was opened. Semantic search, OCR and AI lab extraction are
   explicit, per document actions, and the UI says what each one downloads or
   sends.
9. **The API is guarded like it costs money, because it does.** Each route has
   a per minute limit, AI routes share a daily budget per caller, signed-in
   readers also have a daily token budget, and bodies are size capped and
   validated with Zod before a provider or the database is called. With Redis
   configured the limits are shared by every server instance.
10. **Every new piece is off until switched on.** Redis, Postgres, accounts,
    error reports and the admin page each turn on only when their environment
    variables are set. Without them the app runs exactly as it did before.

## Architecture

<p align="center">
  <img src="docs/readme/architecture.svg" alt="Architecture: the browser reads (with OCR for scans), searches with keywords, section routing and on-device vectors, and checks lab results; guarded Next.js routes forward only passages to Google Gemini" width="100%">
</p>

| Layer                     | Where   | What it does                                                                                                                                                                                                                                                                                                     |
| ------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lib/pdf`                 | browser | pdf.js text runs become lines, columns and tables. Running headers and footers are detected across pages and removed. Scanned pages are rendered to a canvas and read by tesseract.js, and the words become the same positioned text items. Blocks are chunked by heading at about 1,200 characters.             |
| `lib/retrieval`           | browser | BM25 over chunks, a section router that sends summary, plan, reason and medication questions to the headings that answer them, a dense strategy over an IndexedDB vector store keyed by document and model, and reciprocal rank fusion (k = 60) over each list's order. A failed strategy is dropped, not fatal. |
| `lib/embeddings`          | browser | MiniLM L6 (quantized ONNX) in a Web Worker through transformers.js, loaded once per page and cached by the browser.                                                                                                                                                                                              |
| `lib/labs`                | browser | The lab parser, the analyte table, range assessment with plausibility checks, trend grouping, grounding for model output, and the gauge scale. Pure functions, no network.                                                                                                                                       |
| `lib/actions`             | browser | Next steps: the cue rules that find follow-ups, referrals and return precautions, due windows computed from the report date, grounding for model output, the merge of rule and model items, the calendar file and the visit brief questions. Pure functions, no network.                                         |
| `lib/library`             | browser | Builds the save request (passages paired with on-device vectors rounded to 4 decimals, at most 300 passages, the file named only by a SHA-256 hash), and merges readings from other saved reports into the lab panel.                                                                                            |
| `app/api/*`               | server  | Six AI routes (`chat`, `define`, `simplify`, `labs`, `embed`, `actions`), each behind `lib/guard`: rate limit, daily budget, body size cap, Zod schema. Account routes for saved reports, next steps, history, search and export, plus feedback, health and a daily cleanup cron. See the table below.           |
| `lib/ai`                  | both    | Prompts with version tags, reading level and language rules, streaming as NDJSON events, a chain of backup models, structured output for lab rows, a usage tracker, and error translation into messages a reader can act on. `server.ts` holds the keys; `client.ts` is what the browser calls.                  |
| `lib/redis`               | server  | Upstash Redis over HTTP: sliding window rate limits shared by every instance, a 30 day cache for exact definitions (keyed by a hash of the term, models, prompt version and style), and a daily token budget of 300,000 tokens per signed-in reader.                                                             |
| `lib/db`                  | server  | Postgres with pgvector through Drizzle. Accounts, saved reports, lab rows, passages with a 384 number vector (HNSW index) and a generated full-text column (GIN index), the usage ledger and feedback. `pglite:` URLs run Postgres inside the process for local development and tests.                           |
| `lib/auth`                | server  | Better Auth with Google and GitHub sign-in. Sessions live in the database with no cookie cache, so signing a device out takes effect at once. `signedInRoute` checks, in order: feature on, signed in, same origin for writes, rate limit.                                                                       |
| `lib/observability`       | both    | Sentry options with every data collection switch off, and `scrubEvent`, which strips anything that could carry report text before an error report leaves.                                                                                                                                                        |
| `lib/offline`             | browser | The hand written service worker: app code cached first, pages network first, and never the API, account, admin or sign-in pages.                                                                                                                                                                                 |
| `lib/guard`, `lib/limits` | server  | Rate limit rules, the memory limiter, the Redis limiter with a fallback to memory when Redis is slow or down, body reading with a hard byte cap, and the same origin check.                                                                                                                                      |

### Routes

| Route                       | Methods           | Who can call it                 | What it does                                                                                                |
| --------------------------- | ----------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `/api/chat`                 | POST              | anyone, rate limited            | Answers a question from the passages the browser sent, with page citations.                                 |
| `/api/define`               | POST              | anyone, rate limited            | Explains a highlighted term, from the report or as a plain definition (the plain one is cached).            |
| `/api/simplify`             | POST              | anyone, rate limited            | Rewrites an answer already on screen in simpler words.                                                      |
| `/api/labs`                 | POST              | anyone, rate limited            | AI lab extraction, checked against the passages before anything is returned.                                |
| `/api/actions`              | POST              | anyone, rate limited            | Next steps from the passages that ask for something, checked against them, with due dates computed in code. |
| `/api/embed`                | POST              | anyone, rate limited            | Cloud embeddings, only when a reader picks cloud search over the on-device model.                           |
| `/api/auth/*`               | GET, POST         | anyone                          | Sign-in, sign-out, sessions and account deletion, handled by Better Auth.                                   |
| `/api/reports`              | POST, GET, DELETE | signed in                       | Save a report (3 MB cap), list saved reports, delete all of them.                                           |
| `/api/reports/[id]`         | GET, DELETE       | signed in, own reports only     | One saved report, or delete it. Someone else's report and a missing one both answer 404.                    |
| `/api/steps/[id]`           | PATCH             | signed in, own steps only       | Tick a saved next step off, or back on.                                                                     |
| `/api/labs/history`         | GET               | signed in                       | Every saved reading of one test, or all tests, across saved reports.                                        |
| `/api/library/search`       | POST              | signed in                       | Hybrid search over all saved reports: Postgres full-text and pgvector, fused by reciprocal rank fusion.     |
| `/api/account/export`       | GET               | signed in                       | "Download my data": profile, sessions and every saved report as one JSON file.                              |
| `/api/feedback`             | POST              | same origin, rate limited       | A thumbs up or down on one answer, with a reason from a fixed list.                                         |
| `/api/health`               | GET               | anyone                          | Version, which features are on, and whether the database and Redis answer. Never names keys or models.      |
| `/api/cron/cleanup`         | GET               | Vercel Cron, with `CRON_SECRET` | Daily: removes expired sessions and sign-in codes, and usage records older than 90 days.                    |
| `/sw.js`                    | GET               | anyone                          | The service worker.                                                                                         |
| `/.well-known/security.txt` | GET               | anyone                          | How to report a security problem ([RFC 9116](https://www.rfc-editor.org/rfc/rfc9116)).                      |

Pages: `/` (landing), `/viewer`, `/sign-in`, `/account` (overdue and
coming up next steps, saved reports,
search across them, signed-in devices, download my data, delete reports,
delete account), `/account/reports/[id]`, `/admin` (usage, only for
`ADMIN_EMAILS`), `/privacy` and `/terms`.

## Evaluation

`pnpm eval` runs the real retrieval and lab code over six synthetic reports
(two lab panels, an SI unit liver panel with two dates per row, a CT, an MRI, a
discharge summary with vitals and doses) and writes
[`evals/results.md`](evals/results.md). It runs in CI with the models cached.
Gemini embeddings need a key, so `EVAL_CLOUD=1 pnpm eval` writes those to
[`evals/results-cloud.md`](evals/results-cloud.md), and a plain run leaves
that file alone.

<p align="center">
  <img src="docs/readme/eval-retrieval.svg" alt="Mean reciprocal rank over 41 questions: BM25 0.707, BM25 with section routing 0.768, BM25 with MiniLM 0.856, BM25 with MiniLM and section routing 0.892 (shipped, on device), Gemini embeddings alone 0.886, BM25 with Gemini and section routing 0.894" width="100%">
</p>

| Retrieval (41 questions)               |   R@1 |    R@5 |   MRR | Lay language R@5 |
| -------------------------------------- | ----: | -----: | ----: | ---------------: |
| BM25 keywords                          | 65.9% |  75.6% | 0.707 |            61.9% |
| BM25 + section routing                 | 73.2% |  80.5% | 0.768 |            61.9% |
| BM25 + MiniLM (on device)              | 75.6% |  97.6% | 0.856 |           100.0% |
| **BM25 + MiniLM + sections (shipped)** | 80.5% | 100.0% | 0.892 |           100.0% |
| Gemini embeddings alone                | 82.9% |  95.1% | 0.886 |           100.0% |
| BM25 + Gemini + sections               | 80.5% | 100.0% | 0.894 |           100.0% |

What it showed, and what changed because of it:

- **Keywords alone fail lay language.** "Am I anemic?" and "Do I have an
  infection?" share no words with `Hemoglobin 11.2 L` or `WBC 12.4 H`: BM25 finds
  62% of such questions, every embedding model finds all of them.
- **A 23 MB model on the device matches the cloud.** Hybrid search with MiniLM
  and section routing scores 0.892 MRR against 0.894 for Gemini embeddings, so
  semantic search moved on device by default. Of the three local models
  compared (MiniLM, BGE small, GTE small), MiniLM was the best hybrid and the
  smallest download.
- **Summary questions needed routing, not a bigger model.** "What did the scan
  find overall?" was missed by every system, because nothing connects "overall"
  to a heading called IMPRESSION. A small section router fixed it and lifted
  every configuration.
- **The lab parser went from 86% to 100% recall** after the eval exposed a
  table layout it could not read (one column per date) and a vital sign it
  wrongly read as a result (`SpO2 96 %`). It now reads 43 of 43 results with no
  extras, and judges every status correctly.
- **Grounding holds.** Of 129 fabricated model rows (a nudged value, a test the
  report never mentions, a citation to the wrong page), all 129 were dropped,
  every genuine row was kept, and every invented range was stripped.

The corpus is small and was used during development, so treat these as
regression guards, not a benchmark. Retrieval differences of a point or two are
within noise.

### Answer faithfulness

`pnpm eval:answers` checks the answers themselves, in two ways:

- **In code.** Every sentence with a number, unit, abbreviation or bold term is
  a checkable claim. The eval measures how many carry a citation, whether each
  citation points at a page the model was actually shown, and whether the
  claim's numbers and key terms appear on the page it cites.
- **With a judge.** A second Gemini call scores each answer for faithfulness
  against its passages. Before its scores are trusted, the judge is graded on
  14 hand labelled answers (a faithful one, a wrong value, a wrong page and an
  invented fact for each of several tests), so we know how often it agrees with
  a person.

It calls Gemini, so it only runs when asked (`EVAL_ANSWERS=1`, which the script
sets, plus a Google key) and never in CI. Each run has a hard cap on calls
(60 for answers and 60 for judging by default, including retries). Results are
written to [`evals/answers.md`](evals/answers.md), grouped by prompt version, so
an old prompt and a new one can be compared side by side.

The latest run in that file was cut short by the free tier's rate limit, so
read it as a first look. For prompt `chat-2`, all 5 questions were answered,
72.2% of checkable claims carried a citation, and every citation pointed at a
page the model was shown, with the claim's terms found on that page. The judge
agreed with the hand labels on all 3 calibration cases it managed to score,
and the code check alone caught 11 of the 14, because it cannot see an invented
fact that carries no number or test name. That gap is why the judge exists.

### Next steps

`pnpm eval` also scores next steps over 13 synthetic reports, including one
laid out like a messy discharge PDF, and writes
[`evals/results-actions.md`](evals/results-actions.md).

| Next steps (13 reports) | Precision | Recall | Due window right | Urgent banner right |
| ----------------------- | --------: | -----: | ---------------: | ------------------: |
| Rules only, no model    |    100.0% |  77.3% |           9 of 9 |            13 of 13 |

Every miss of the rules is a medicine change ("Stop lisinopril"), which is
what the optional AI read is for. Its items are kept only if the quote is on
the cited page and the drug and timing sit inside that quote; the fabrication
test feeds it invented quotes, wrong pages, made-up timings and drugs, and all
71 were dropped while all 22 real ones were kept. Running the real sample
report through the rules found headings and a run-together medication table
listed as steps, so labels and over-long "sentences" are now skipped, and the
messy layout case keeps it that way. The reports were written by us and tuned
on, so these numbers guard against regressions; they are not a benchmark.
See [ADR 0010](docs/adr/0010-next-steps-rules-first.md).

## How lab results are read

```mermaid
flowchart LR
    T["Table rows<br/>in the PDF<br/>(or from OCR)"] --> P["Cell parser<br/>name · value · unit<br/>range · flag · date"]
    M["Gemini structured output<br/>(opt in)"] --> V{"Name and value<br/>on the cited page?"}
    V -- no --> X["Dropped,<br/>and counted"]
    V -- yes --> F
    P --> F{"Report<br/>flag?"}
    F -- yes --> S1["Use the flag"]
    F -- no --> R{"Printed range,<br/>and plausible?"}
    R -- yes --> S2["Compare with it"]
    R -- no --> K{"Known test,<br/>same unit?"}
    K -- yes --> S3["Compare with a broad<br/>adult range, marked typical"]
    K -- no --> S4["No range shown"]
```

**The parser reads cells by what they look like, not by column position.**
Extracted rows rarely line up with their header: in the sample report the row
number is sometimes its own cell and sometimes fused to the test name
(`10 AST`). So each row is scanned for a name, then the first result shaped
cell after it (`6.1`, `<0.5`, `1,001 H`, `140 mmol/L`), then whatever unit,
range, flag or date follows. A number beside a label is only kept when the
name is a known test or the row carries a unit or a range, which is what
keeps `Visit Number: 11186424686` and `MRN: 1234567` out. Vital signs are
excluded by name, and a header that prints one date per column yields one
reading per date.

**Typical ranges are deliberately broad and deliberately incomplete.** When a
report prints no range, Clairo compares with an interval wide enough to cover
the common published adult ranges, so a value is flagged only when most labs
would flag it too. Tests whose normal range depends on context the report may
not state are left out on purpose: random glucose, lipids (targets depend on
cardiac risk), and sex specific hormones. Names match exactly after
normalizing, so `Direct bilirubin` never borrows the total bilirubin range, and
a unit mismatch (`mmol/L` against a `mg/dL` range) means no comparison at all.

**A printed range is trusted, unless it cannot be right.** On the scanned test
fixture, OCR read potassium's `3.5-5.3` as `3.5-53`. A limit that far from every
published interval for a known test is set aside as misread, the typical range
is used instead, and the panel says so. The report's own `H` still decides the
status, and OCR pages carry a banner asking the reader to check values against
the image.

**Censored values are handled honestly.** `<0.5` is only judged when every
value it could stand for lands on the same side of the range.

**Saved reports keep the rows, not the verdicts.** A saved lab row is stored as
the report printed it. Its status is worked out again in the browser by the
same code, so a saved report can never disagree with a freshly opened one.

On the bundled sample, the parser reads all 12 lab rows and nothing else,
groups them into 7 tests, and flags lactate, ALT and AST, which matches the
report's own summary that liver enzymes "remain slightly above normal values".
That exact outcome is a test (`src/lib/labs/sample.test.ts`) run against the
real PDF.

## How a question is answered

```mermaid
sequenceDiagram
    autonumber
    actor Reader
    participant B as Browser
    participant R as /api/chat
    participant G as Gemini
    Reader->>B: What is out of the normal range?
    B->>B: BM25, section routing and on-device vectors, fused by RRF
    B->>R: question, top 6 passages, earlier turns, reading level and language
    R->>R: rate limit, daily budget, size cap, Zod
    R->>G: grounding rules + numbered passages with page labels
    G-->>R: token stream
    R-->>B: NDJSON delta events, or an error event
    B-->>Reader: answer, each [p.N] a page jump
```

The instructions put grounding first: answer only from the passages, cite a
page for every claim, say plainly when the report does not answer, and never
guess a value. Questions about prognosis get a kind answer that points back to
what the report says and to the doctor who ordered it, rather than a refusal.
Passages travel with the newest question rather than the instructions, so each
turn is grounded in what retrieval found for that turn, and the context is
capped at 12,000 characters with the weakest passages dropped first.

A reading level or language choice adds a short rule to the end of the
instructions. The default (standard English) adds nothing, so the standard
prompt is unchanged. Each prompt carries a version tag (`PROMPT_VERSIONS` in
[`src/lib/ai/prompt.ts`](src/lib/ai/prompt.ts)), which is stored with every
usage record, rating, cached definition and eval result, so a change in
wording can be measured rather than guessed.

When a provider fails, the reader sees why. A rate limit, a rejected key, an
overloaded model, a timeout and a missing model each get their own message,
and a stream that fails halfway keeps the part that already arrived. If backup
models are configured, the next one is tried as long as the first has not yet
started its answer.

## Engineering

- **468 unit tests** in 54 files across the PDF pipeline, OCR conversion,
  retrieval and section routing, vector stores, lab parsing and assessment,
  request guards and rate limit fallback, the Redis cache and token budget,
  prompts and styles, the usage ledger, error scrubbing, the service worker,
  streaming transport, error handling, the AI route wrapper (limits, size
  caps and validation in order), and the viewer's chat, explanations, file
  opening and text extraction, including cancelling a request when its panel
  closes. Lab extraction
  is tested against a mock model (`MockLanguageModelV4`), including a model
  that invents a value and has it discarded.
- **32 database tests** (`pnpm test:db`) against a real Postgres with pgvector,
  running inside the test process through PGlite: saving, replacing, trends,
  hybrid search, export, usage records and cleanup, plus the signed-in,
  feedback, lab extraction and cron routes with real sessions. One of them checks that
  every function in `reports.ts` gives one reader nothing of another's, and
  that deleting an account removes everything it saved.
- **A coverage floor.** Unit test coverage of `src/lib` is measured in CI, and
  the build fails if it drops below the floor set in
  [`vitest.config.mts`](vitest.config.mts), so it can only go up.
- **22 Playwright tests in a real browser** against a production build, with
  every AI route mocked: lab results and page jumps, keyword and on-device
  semantic search, a streamed answer with citations, explaining a highlighted
  term, a rate limited answer, AI lab extraction, **OCR of a scanned PDF
  fixture**, refusing a file that is not a PDF (with or without a report
  open), the health check, the
  security headers, and **the full signed-in journey** (create an account,
  save the example, find and search it, delete it, delete the account). Two
  of them assert that no request reaches the app's API at all. The streaming
  test caught a real bug: the chat client rendered the NDJSON wire format as
  the answer.
- **Automated accessibility checks.** Six of those tests run the axe checker
  over the landing, privacy, terms, not found, viewer and sign-in pages, and
  fail on any serious or critical problem (missing labels, low contrast,
  broken structure for screen readers).
- **Two evaluation harnesses** (see [Evaluation](#evaluation)): retrieval and
  lab parsing in CI, answer faithfulness on demand.
- **CI on every push and PR** (see [`.github/workflows`](.github/workflows)):
  `format:check`, `lint`, `typecheck`, `test:coverage`, `test:db`,
  `db:check`, a dependency audit, then `build`. `db:check` checks that the
  migration history is consistent, and the audit fails on known high
  severity problems in the packages the site runs. The retrieval eval and the end to end suite run as
  separate jobs, and the end to end job runs with accounts switched on,
  against a throwaway in-process database (`pglite:memory`).
- **Production migrations need a person.** After CI passes on `main`, a job
  applies new database migrations to production, but only once someone
  approves it in the `production` environment, the same way infrastructure
  changes are applied.
- **Checks after deploy.** When Vercel finishes a deployment, the browser
  tests run against the real URL: the full suite on previews, a quick smoke
  test (health, headers, landing page) on production.
- **Security scanning.** CodeQL reads the TypeScript for security mistakes on
  every pull request and once a week. Infrastructure changes are checked with
  Terraform validate, TFLint and Checkov before a person approves them.
- **Uptime.** A scheduled workflow asks `/api/health` every 30 minutes and
  fails, which emails the repository's watchers, unless the answer is `ok`.
- **Strict TypeScript with no `any`**, and a validated environment
  ([`src/env.ts`](src/env.ts)) that fails the build with a readable message
  when a variable is malformed, and refuses email sign-in on a production
  deployment.
- **Security headers on every page**: a content security policy, HSTS,
  `nosniff`, a strict referrer policy, a permissions policy and
  `frame-ancestors 'none'` (see [`next.config.ts`](next.config.ts)). The full
  list of defenses is in the [threat model](docs/security/threat-model.md).
- **Accessibility built in**: tab roles wired to their panels, live regions for
  streamed answers, search results and model downloads, visible focus rings,
  and reduced motion respected by the hero and its preview.

### Stack

|               |                                                                                                                      |
| ------------- | -------------------------------------------------------------------------------------------------------------------- |
| App           | Next.js 16 (App Router, Turbopack) · React 19 · TypeScript                                                           |
| UI            | Tailwind CSS v4 · shadcn/ui (Radix) · Motion · lucide · Newsreader and Geist                                         |
| PDF           | pdf.js (`pdfjs-dist`) via `react-pdf` · tesseract.js for OCR                                                         |
| On device     | transformers.js (ONNX Runtime Web) · MiniLM L6 sentence embeddings in a Web Worker                                   |
| AI            | Vercel AI SDK v7 · Gemini (chat and embeddings) · Claude on Amazon Bedrock as a backup · Zod structured output       |
| Storage       | IndexedDB (vectors, in the browser) · Postgres with pgvector on Neon · Drizzle ORM and migrations · PGlite for local |
| Accounts      | Better Auth · Google and GitHub sign-in                                                                              |
| Shared limits | Upstash Redis (rate limits, definition cache, token budget)                                                          |
| Observability | Sentry (errors only, scrubbed) · Vercel Web Analytics (page views, no cookies) · `/admin` usage page                 |
| Cloud         | Vercel · AWS (Bedrock, budgets and kill switch) with Terraform in [`infra/`](infra/README.md)                        |
| Quality       | Vitest · Playwright · ESLint · Prettier · Husky · GitHub Actions · CodeQL                                            |

## Run it locally

Requires Node 24 and pnpm 11.

```bash
pnpm install                 # also installs the Husky pre-commit hook
cp .env.example .env.local   # optional: add a key to switch on the AI features
pnpm dev
```

Open <http://localhost:3000>, then **Try the example**.

### Run it locally with accounts

Accounts need a database, a secret, and a way to sign in. None of it needs
Docker or a cloud account: a `pglite:` database runs Postgres (pgvector
included) inside the dev server and applies the migrations when it opens. Add
these to `.env.local`:

```bash
DATABASE_URL=pglite:./.data/clairo
BETTER_AUTH_SECRET=   # 32 or more characters: openssl rand -base64 32
AUTH_EMAIL_PASSWORD=1 # email and password sign-in, for development only
```

Restart `pnpm dev`, open `/sign-in`, and choose **Create account**. Saved data
lives in `.data/clairo`; delete that folder to start fresh. Use
`DATABASE_URL=pglite:memory` for a database that disappears when the server
stops. To try Google or GitHub sign-in instead, create an OAuth app with the
callback URL `http://localhost:3000/api/auth/callback/google` (or `/github`)
and set its client id and secret.

### Environment variables

Every variable is optional. Each group switches on one feature, and
[`src/env.ts`](src/env.ts) checks them all at build time.

| Variable                                             | Default                                                     | Purpose                                                                                                                                                                                                     |
| ---------------------------------------------------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GOOGLE_GENERATIVE_AI_API_KEY`                       | none                                                        | A [Google AI Studio key](https://aistudio.google.com/apikey). Switches on chat, definitions, AI lab extraction and cloud semantic search.                                                                   |
| `AI_CHAT_MODEL`                                      | `google/gemini-3.5-flash-lite,google/gemini-3.1-flash-lite` | Chat, definitions and simplify, as `provider/model`. A comma separated list makes the later models backups, tried in order when the one before fails or says nothing within a few seconds.                  |
| `AI_EXTRACT_MODEL`                                   | `google/gemini-3.7-flash,google/gemini-3.5-flash-lite`      | AI lab extraction and next steps, in the same form. Falls back to `AI_CHAT_MODEL` when none of these can be reached.                                                                                        |
| `AI_EMBEDDING_MODEL`                                 | `google/gemini-embedding-001`                               | Cloud semantic search. On-device search needs no key.                                                                                                                                                       |
| `AWS_PROFILE`                                        | none                                                        | On a laptop, the AWS CLI profile to use for `bedrock/*` models (sign in first with `aws sso login`).                                                                                                        |
| `AWS_ROLE_ARN`                                       | none                                                        | On Vercel, the role the site borrows for `bedrock/*` models. It comes from `terraform output vercel_role_arn`, so no AWS keys are stored.                                                                   |
| `BEDROCK_REGION`                                     | `us-east-1`                                                 | Where Bedrock calls go.                                                                                                                                                                                     |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | none                                                        | Upstash Redis, for rate limits shared by every server instance, the definition cache and the token budget. Vercel's Upstash integration may name them `KV_REST_API_URL` and `KV_REST_API_TOKEN`; both work. |
| `DATABASE_URL`                                       | none                                                        | Postgres for accounts, saved reports and the usage ledger. A `postgres://` URL (Neon in production), or `pglite:memory` or `pglite:<folder>` for a database inside the server process.                      |
| `BETTER_AUTH_SECRET`                                 | none                                                        | Signs sessions. At least 32 characters. Changing it signs everyone out.                                                                                                                                     |
| `BETTER_AUTH_URL`                                    | the request's host                                          | The site's fixed address in production, such as `https://clairo.example`. Without it, only localhost and `*.vercel.app` hosts are accepted.                                                                 |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`           | none                                                        | Sign in with Google. The callback URL is `<site>/api/auth/callback/google`.                                                                                                                                 |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`           | none                                                        | Sign in with GitHub. The callback URL is `<site>/api/auth/callback/github`.                                                                                                                                 |
| `AUTH_EMAIL_PASSWORD`                                | off                                                         | Email and password sign-in, for local development and the end to end tests. The build refuses it when `VERCEL_ENV` is `production`.                                                                         |
| `ADMIN_EMAILS`                                       | none                                                        | Comma separated emails that may open `/admin`. For everyone else the page does not exist.                                                                                                                   |
| `CRON_SECRET`                                        | none                                                        | At least 16 characters. Vercel Cron sends it with each call to `/api/cron/cleanup`, and nobody else can trigger the job.                                                                                    |
| `NEXT_PUBLIC_SENTRY_DSN`                             | none                                                        | Error reports to Sentry. Without it, Sentry is not even added to the build, and errors only go to the server logs.                                                                                          |
| `SENTRY_ORG`, `SENTRY_PROJECT`, `SENTRY_AUTH_TOKEN`  | none                                                        | Build time only: upload source maps to Sentry so stack traces are readable. Skipped when the token is missing.                                                                                              |
| `VERCEL_ENV`                                         | set by Vercel                                               | `production`, `preview` or `development`. Read, never set by hand.                                                                                                                                          |
| `SKIP_ENV_VALIDATION`                                | unset                                                       | Set to `1` to build with an invalid environment.                                                                                                                                                            |

Accounts switch on only when `DATABASE_URL`, `BETTER_AUTH_SECRET` and at least
one way to sign in are all set. A model id naming a provider the server can't
sign in to is skipped, and if none are left the feature is switched off rather
than failing mid request.

### Scripts

| Script               | What it does                                                                                                                                                            |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm dev`           | Dev server (Turbopack)                                                                                                                                                  |
| `pnpm build`         | Production build, validating the environment first                                                                                                                      |
| `pnpm start`         | Serve the production build                                                                                                                                              |
| `pnpm lint`          | ESLint (`pnpm lint:fix` to fix what it can)                                                                                                                             |
| `pnpm typecheck`     | `next typegen` and `tsc --noEmit`                                                                                                                                       |
| `pnpm test`          | Vitest unit tests (`pnpm test:watch` to rerun on save)                                                                                                                  |
| `pnpm test:coverage` | Unit tests with coverage, failing below the floor in `vitest.config.mts`                                                                                                |
| `pnpm test:db`       | Database tests against an in-process Postgres with pgvector                                                                                                             |
| `pnpm test:e2e`      | Playwright against a production build. Run `pnpm exec playwright install chromium` once first, or set `PW_CHANNEL=chrome` or `msedge` to use a browser you already have |
| `pnpm eval`          | The retrieval and lab eval; `EVAL_CLOUD=1` adds Gemini embeddings                                                                                                       |
| `pnpm eval:answers`  | The answer faithfulness eval. Calls Gemini, so it needs a key and is capped                                                                                             |
| `pnpm db:generate`   | Write a new migration in `drizzle/` from changes to `src/lib/db/schema.ts`                                                                                              |
| `pnpm db:migrate`    | Apply migrations to `DATABASE_URL` (in production, the approved CI job does this)                                                                                       |
| `pnpm db:check`      | Check that the migrations are consistent with each other                                                                                                                |
| `pnpm db:studio`     | Browse the database in Drizzle Studio                                                                                                                                   |
| `pnpm format`        | Prettier (`pnpm format:check` to check without writing)                                                                                                                 |

## Operations

How the live site is watched and kept tidy. Step by step guides for when
something goes wrong are in [`docs/runbooks/`](docs/runbooks/README.md).

- **Health check.** `GET /api/health` answers with the version, the commit,
  which features are on, and whether the database and Redis respond within two
  seconds. `status` is `ok`, or `degraded` when something configured is down.
  It never names keys or models.
- **Uptime.** A GitHub Actions workflow calls the health check every 30
  minutes and fails unless the status is `ok`. A failed run emails whoever
  watches the repository. It needs the repository variable `PRODUCTION_URL`.
- **Admin page.** `/admin` shows the last 14 days of AI use: calls, estimated
  cost, the share that failed, the share served from cache, and per model
  latency (p50 and p95) and failure rate, plus the thumbs up rate for each
  prompt version. It is built from the usage ledger, which holds no questions
  or answers. Costs are estimates from token counts (Claude Haiku 4.5 at $1 in
  and $5 out per million tokens; Gemini on the free tier counted as $0); the
  provider's bill is the real number.
- **Daily cleanup.** Vercel Cron calls `/api/cron/cleanup` at 04:17 UTC (see
  [`vercel.json`](vercel.json)). It deletes expired sessions and sign-in codes,
  and usage records older than 90 days.
- **Spending guard.** AWS has a $10 monthly budget with email alerts, and a
  kill switch that blocks the site's paid AI calls once $8 has been spent,
  until the next month. See [`infra/README.md`](infra/README.md).

### What it costs

Everything runs on a free tier except the backup model, which is pay per use
and capped.

| Service                           | Plan              | Cost                           |
| --------------------------------- | ----------------- | ------------------------------ |
| Vercel (hosting, cron, analytics) | Hobby             | $0                             |
| Neon (Postgres with pgvector)     | Free              | $0                             |
| Upstash Redis                     | Free              | $0                             |
| Sentry                            | Developer         | $0                             |
| Gemini API                        | Free tier         | $0                             |
| GitHub Actions                    | Public repository | $0                             |
| AWS (Claude on Bedrock)           | Pay per use       | Capped by a $10 monthly budget |
| A custom domain                   | Optional          | About $10 a year               |

Deliberately not done, to keep it that way: storing PDFs, email sign-in and
notifications (no email provider), Amazon Textract, containers, self-hosted
monitoring, our own database backups (see
[ADR 0007](docs/adr/0007-no-own-backups.md)), and payments.

## Project layout

```
src/
  app/
    page.tsx              Landing page
    viewer/page.tsx       The reader (?example=1 opens the sample)
    sign-in/              Sign in with Google or GitHub
    account/              Saved reports, search, devices, download and delete
    admin/                Usage page for ADMIN_EMAILS
    privacy/ terms/       Plain language policies
    api/                  AI routes, account routes, feedback, health, cron
    sw.js/                The service worker
    manifest.ts           Install as an app
  components/
    viewer/               PDF view with OCR, search, lab results, chat, explain popover, save
    account/              Sign-in options, user menu, account sections, library search
    ui/                   shadcn/ui primitives
  lib/
    pdf/                  Layout aware extraction, header and footer removal, OCR, chunking
    retrieval/            BM25, section routing, dense search, vector stores, fusion
    embeddings/           On-device sentence models in a Web Worker
    labs/                 Lab parser, analytes and ranges, assessment, trends, grounding
    ai/                   Prompts and versions, styles, streaming, fallbacks, ledger, failures
    library/              Save payload and readings from other saved reports
    db/                   Drizzle schema, connection, reports (tenant scoped), usage
    auth/                 Better Auth setup, session lookup, signed-in route wrapper
    redis/                Upstash client, shared rate limits, definition cache, token budget
    observability/        Sentry options and the scrubber
    offline/              Service worker source
    guard.ts              Rate limiting and request validation
    limits.ts             Picks Redis or memory for rate limits
  env.ts                  Typed, validated environment
  instrumentation*.ts     Starts Sentry when it is configured
drizzle/                  SQL migrations
evals/                    Synthetic corpus, metrics, harnesses, results
e2e/                      Playwright tests and the scanned PDF fixture
infra/                    Terraform for AWS (Bedrock role, budgets, kill switch)
docs/
  adr/                    Architecture decision records
  runbooks/               What to do when something breaks
  security/               Threat model
  readme/                 Banner, diagrams, chart, screenshots
```

## Privacy

What stays on your device, what leaves it, and what is kept. The in-app
[privacy page](src/app/privacy/page.tsx) says the same in fewer words.

**Stays on your device**

- Opening, reading, OCR, searching and checking lab results never leave the
  browser.
- On first use, on-device search downloads its model from Hugging Face and
  ONNX Runtime from jsDelivr, and OCR downloads tesseract.js and its English
  model from jsDelivr. These are downloads only; nothing about the document is
  sent, and the browser caches them.

**Leaves your device, only when you ask for it**

- **AI requests.** A question sends the question and up to 6 matching
  passages. A definition sends the highlighted text and up to 4 passages.
  Cloud semantic search, if chosen instead of on-device, sends the report's
  chunk text once. AI lab extraction sends only passages that look like
  measurements, and skips tables that merely contain digits, such as names
  with dates of birth or phone numbers. None of this is stored on the server.
  A plain definition (one that does not use the report) is cached for 30 days
  under a hash of the term, so nothing from a report can end up in the cache.
- **Saved reports.** This is the one other thing that leaves the device, and
  only when a signed-in reader chooses **Save to my account**. It stores the
  report's title, the lab results read from it, its text passages (up to 300),
  and the search vectors made on the device. Never the PDF, and the file is
  named only by a hash. The account page can download everything held about
  you as one file, delete any saved report or all of them, sign out other
  devices, and delete the account with everything in it.

**Recorded about use**

- **Usage ledger.** For each AI request: the route, which model answered,
  prompt version, token counts, estimated cost, how long it took, how it ended,
  whether it came from the cache, and the account id if signed in. There is no
  column for the question, the passages or the answer. Records are deleted
  after 90 days.
- **Ratings.** A thumbs up or down and a reason picked from a fixed list. No
  free text.
- **Analytics.** Page views, counted by Vercel Web Analytics without cookies
  and without the part of the address after a question mark.
- **Error reports.** Sent to Sentry only when it is configured, with every
  data collection option off, no performance tracing and no session replay.
  Before a report leaves, request bodies, cookies, query strings, breadcrumbs,
  user details, extra data and stack frame variables are removed, and any
  message longer than 60 characters or containing a digit is replaced.

**Your provider's terms still apply.** Check your AI provider's data terms
before using real records. On Google's unpaid Gemini API tier, submitted
content may be used to improve Google's products; a paid tier changes that.

## Roadmap

- [x] An evaluation harness for retrieval, lab parsing and grounding, in CI.
- [x] OCR for scanned reports that have no text layer.
- [x] In-browser embeddings, so semantic search sends nothing.
- [x] Playwright end to end tests against a mocked model.
- [x] Deploy, with rate limits moved from per instance memory to a shared
      store (Redis).
- [x] Answer faithfulness in the eval: citation accuracy and an LLM judge on
      generated answers.
- [x] Optional accounts and Postgres with pgvector, for trends across reports.
- [x] Explanations in other languages, and a reading level control.

- [x] Next steps: follow-ups with due dates, a calendar file, a visit brief,
      and overdue reminders for saved reports.

**Next**

- [ ] Chat across all saved reports, with citations such as `[Report 2, p.3]`.
- [ ] A more precise scan reader (Amazon Textract) for hard scans, as a
      stretch.

## Disclaimer

Clairo explains what a document says. It does not interpret what a result means
for your health, and it is not a substitute for the clinician who ordered the
test. The bundled example is a public sample discharge summary; everything in
`evals/` and `e2e/fixtures/` is synthetic.

## License

[MIT](LICENSE). To report a security problem, see [SECURITY.md](SECURITY.md).
Contributions are welcome; start with [CONTRIBUTING.md](CONTRIBUTING.md).
