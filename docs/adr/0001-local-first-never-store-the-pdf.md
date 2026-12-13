# 1. Read on the device, and never store the PDF

- Status: accepted
- Date: 2026-10-23

## Context

A medical report is about as personal as a document gets. Readers will only
trust a tool with one if they can see where it goes. Most document chat apps
upload the whole file to a server, index it there, and keep it.

Modern browsers can do almost all of the work themselves: pdf.js reads the
text and layout, tesseract.js reads scanned pages, a 23 MB sentence model
(MiniLM) makes search vectors in a Web Worker, and IndexedDB stores them. The
retrieval eval showed that this on-device search scores within noise of a
cloud embedding model (0.892 against 0.894 mean reciprocal rank).

Version 1 adds accounts, so readers can follow a result across reports. That
needs something stored on the server.

## Decision

- Reading, OCR, chunking, search and lab checks all run in the browser. The
  server never receives the file.
- AI features send only the passages a request needs, and only when the reader
  asks for something that needs a model.
- Saving is a separate, explicit action for signed-in readers. It stores what
  was read from the report (title, lab rows, up to 300 text passages and their
  on-device vectors, rounded to 4 decimals), never the PDF. The file is
  recognised by a SHA-256 hash of its contents, so saving it twice replaces
  the first copy. (Until November 2026 this hashed the name and size, which let
  two different files with the same name and size overwrite each other.) The
  reader picks the saved copy's name in the save dialog, so a file name with a
  person's name in it need not be sent.
- Saved lab rows keep what the report printed, not a verdict. The browser works
  out the status again with the same code, so a saved report always agrees
  with a freshly opened one.

## Consequences

- There is no server copy to leak, back up or delete for anyone who doesn't
  save. For those who do, the stored data can be rebuilt from the reader's own
  PDF, which is what makes [ADR 0007](0007-no-own-backups.md) possible.
- A saved report cannot show the original pages. The account page shows the
  passages and lab results, and the reader opens their own PDF to see more.
- The first semantic search or OCR on a device downloads a model. The UI says
  so before it happens.
- Passages are still text from the report, so saved data is sensitive. It gets
  tenant isolation, export and deletion (see the
  [threat model](../security/threat-model.md)).
