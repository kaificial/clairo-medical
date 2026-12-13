# Contributing to Clairo

Thanks for helping. This page covers how to set up, what has to pass before a
change goes in, and the few house rules that keep the code and the writing
consistent.

## Set up

You need Node 24 and pnpm 11.

```bash
pnpm install                 # also installs the Husky pre-commit hook
cp .env.example .env.local   # every setting is optional
pnpm dev
```

Open <http://localhost:3000> and choose **Try the example**.

To work on accounts and saved reports, add these to `.env.local`. They give
you a real Postgres with pgvector running inside the dev server, with no
Docker or cloud account:

```bash
DATABASE_URL=pglite:./.data/clairo
BETTER_AUTH_SECRET=   # 32 or more characters: openssl rand -base64 32
AUTH_EMAIL_PASSWORD=1
```

To work on the AI features, add a free
[Google AI Studio key](https://aistudio.google.com/apikey) as
`GOOGLE_GENERATIVE_AI_API_KEY`. Every other variable is described in the
[README](README.md#environment-variables).

## Before you open a pull request

Run the same checks CI runs:

```bash
pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm test:db
```

CI also runs `pnpm test:coverage`, which fails if unit test coverage of
`src/lib` drops below the floor in `vitest.config.mts`, `pnpm db:check`, and
a dependency audit. If you add code to `src/lib`, add tests with it.

Then the end to end tests, which build the app and drive a real browser.
Playwright needs its own copy of Chromium. Download it once, and again after
Playwright is updated (otherwise every test fails with "please run playwright
install"):

```bash
pnpm exec playwright install chromium
pnpm build
pnpm test:e2e
```

If Playwright's Chromium won't install on your machine, use a browser you
already have instead: `PW_CHANNEL=msedge pnpm test:e2e` or
`PW_CHANNEL=chrome pnpm test:e2e`. Every AI route is mocked in these tests,
so no key is needed. To include the signed-in journey, run them with the
three account variables above set (CI uses `DATABASE_URL=pglite:memory`).
The suite includes axe accessibility checks, which fail on any serious or
critical problem, so a new page or control needs proper labels and contrast.

If you changed retrieval, the lab parser or prompts, run the evals too:

- `pnpm eval` for retrieval and lab parsing. It is free and runs in CI.
- `pnpm eval:answers` for answer faithfulness. It calls Gemini, so it needs a
  key and is capped at 60 answer calls and 60 judge calls per run. Commit the
  updated `evals/answers.md`.

The pre-commit hook runs ESLint and Prettier on the files you staged.

## House rules

### Writing

Docs, comments, UI text and commit messages are read by patients, recruiters
and engineers alike. Write so all of them can follow:

- Plain, human words and short sentences. Say why before how, and explain a
  technical term the first time it appears.
- No em dashes, en dashes, or a spaced hyphen used to join two clauses. Use a
  comma, a period, a colon or parentheses instead. Hyphenated words and list
  bullets are fine.
- Keep comments few and useful: say why the code does something, not what it
  does.
- Be accurate. Read the code before describing it, and never claim a number
  or a guarantee you have not measured.

### Prompts

Every prompt has a version in `PROMPT_VERSIONS` (`src/lib/ai/prompt.ts`).
**Bump the version whenever you change a prompt's wording**, for example
`chat-2` to `chat-3`. The version is part of the definition cache key and is
stored with every usage record, rating and eval result, so bumping it is what
keeps old and new answers from being mixed up.

### Database migrations

- Change the schema in `src/lib/db/schema.ts`, then run `pnpm db:generate` to
  write a migration in `drizzle/`. Commit both.
- **Never edit a migration that has already been applied anywhere.** Fix a
  mistake with a new migration.
- Migrations only add things (new tables, new nullable columns, new
  indexes), because they run while the previous version of the site is still
  serving. To remove something, first ship code that no longer uses it.
- Any function that reads or writes saved reports belongs in
  `src/lib/db/reports.ts`, takes the user id as its first argument, and
  filters on it. Add a case to `reports.db.test.ts` that shows another
  reader gets nothing.

Production migrations are applied by an approved CI job, after trying them on
a Neon branch. See [the runbook](docs/runbooks/production-migrations.md).

### Privacy

Nothing from a reader's report may reach logs, error reports, analytics,
caches or the usage ledger. If your change touches any of those, read
[ADR 0008](docs/adr/0008-monitoring-that-cannot-see-reports.md) first, and
add a test.

### Big decisions

If a change picks one approach over another in a way someone will later ask
about, add a short record to [`docs/adr/`](docs/adr/README.md).

## Security

Please don't open a public issue for a security problem. See
[SECURITY.md](SECURITY.md).
