# 7. No backups of our own

- Status: accepted
- Date: 2026-10-23

## Context

Running our own backups means a scheduled dump, somewhere to keep it, keys to
protect it, and a restore that someone has actually tried. Each copy is also
one more place sensitive data lives, and one more thing to delete when a
reader deletes their account.

What we hold is small and replaceable. A saved report is built from the
reader's own PDF ([ADR 0001](0001-local-first-never-store-the-pdf.md)), so if
it were lost, opening the file and pressing Save again rebuilds it. Usage
records are deleted after 90 days anyway.

## Decision

Don't run our own backups. Rely on Neon's built in history, which can restore
the database (or a new branch of it) to a recent point in time. The steps are
in the [restore runbook](../runbooks/restore-from-neon-history.md).

## Consequences

- Nothing to run, pay for, or secure.
- A deleted account is really gone once Neon's history window has passed.
- Loss older than Neon's restore window cannot be undone. The worst case is
  that readers save their reports again; accounts themselves come back on the
  next Google or GitHub sign-in.
- The free plan's history window is short. Check its current length in the
  Neon console before relying on it, and act quickly after a bad change.
