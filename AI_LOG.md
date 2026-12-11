# AI log

OpenAI Codex in ChatGPT helped read the assessment, implement the app, write the tests and prepare the Markdown files.

## Main prompts

- Build the Cinderford assessment from the supplied ZIP using React, TypeScript, Node, Express and SQLite. Use the brief and inbox to determine what can be billed.
- Make sensible assumptions and record them. Include the run instructions, answer to Glen, decisions and AI log.
- Deliver a local download. Keep the interface, comments and explanations short.

These are summaries of the instructions given during the build.

## Verification

Codex ran the following checks in the build workspace:

- Recalculated the opening balance separately from the application using Python, decimal prices and the original CSVs. All 24 order totals agreed.
- Ran the TypeScript build and 14 automated tests. These cover the four adjustments, historical invoices, duplicate imports, conflicting records, Granary’s release, permissions, stale previews, concurrent invoice requests, rollback and restart.
- Used Chromium to issue the Harbor Pilots invoice, review a resend, reimport a file, load a new Granary shipment and look up orders as a sales rep.
- Started the project from a fresh clone and compared the supplied files byte-for-byte with the original archive.

Candidate-run checks can be added here after local review.
