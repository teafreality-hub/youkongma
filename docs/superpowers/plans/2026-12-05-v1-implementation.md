# 有空嗎 V1.0 implementation plan

## Scope and assumptions

- Create a standalone `youkongma/` project inside the current task workspace; the workspace currently contains no project to replace.
- Ship a local-first React, TypeScript, and Vite PWA. No login, remote data store, paid service, AI API, or public deployment.
- Treat unclear, possible, conflicting, and unknown availability as not confirmed. Keep source text and review issues visible.
- Use the previous product brief as the approved design. This plan is for implementation, tests, build, and delivery.
- Verify every selected dependency's license and suitability from its canonical project/release sources; do not copy source code from reference schedulers.

## Files and responsibilities

- `src/core/`: framework-independent parsing, interval arithmetic, candidate scheduling, and domain types.
- `src/storage/`: IndexedDB persistence and versioned backup validation.
- `src/import-export/`: chat/table adapters plus text, CSV, JSON, PNG, and ICS export.
- `src/app/` and `src/components/`: event setup, participant input, review, results, history, settings, and responsive navigation.
- `tests/`: parser, interval/scheduler, persistence/export, and browser-flow coverage, with a categorized 600+ case corpus.
- `docs/`: product decisions, parsing boundaries, data model, open-source/license research, deployment, test plan, and observed acceptance report.
- `README.md`, `THIRD_PARTY_NOTICES.md`, package lockfile, and `dist/`: setup, notices, deploy-ready output, and reproducible delivery.

## Steps

1. **Check open-source options and licenses.** Verify the named scheduling and parser references plus chosen npm dependencies, document what is used versus only studied, and record license/version/source URLs. Keep the first build dependency-light and avoid copying code.
2. **Create the project shell.** Add strict TypeScript, Vite, React, PWA manifest/service worker, test/build scripts, privacy defaults, app icon, and mobile viewport. Confirm the empty app installs and builds.
3. **Build the pure scheduling core test-first.** Define half-open epoch-millisecond intervals; implement merge, intersection, subtraction, clipping, recurrence expansion, exact full-duration attendance, required-member rules, ranking, and alternatives. Add edge tests before each behavior.
4. **Build the conservative Chinese parser test-first.** Add normalization for Traditional/Simplified Chinese, explicit dates/times, relative dates only with a message reference date, dayparts, negation, exclusions, preferences, recurrence, corrections, contradictions, and reference phrases. Preserve unsupported or ambiguous clauses as review issues; never promote them to confirmed availability.
5. **Create the 600+ case corpus and accuracy report.** Categorize deterministic fixtures across dates, times, semantics, recurrence, multi-person chat, ambiguity, boundaries, and invalid inputs. Keep a held-out fixture set and report exact precision/coverage; do not claim targets that the run does not demonstrate.
6. **Add local data and review flow.** Store events, members, source messages, parsed rules, issues, and manual overrides in IndexedDB. Support date-range changes without extending absolute statements, source traceability, event deletion, clear-all, and validated JSON backup/restore.
7. **Add input and outputs.** Support per-person text, pasted chat, TXT/CSV/TSV and spreadsheet-like tables, manual intervals, participant edits/merge/split, and text/CSV/JSON/PNG/ICS exports. Keep export privacy choices explicit.
8. **Build the responsive product UI.** Provide event/date/activity-length/attendee settings, intake and parse review, uncertain-item correction, participant availability, exact candidate results, per-person attendance details, history/settings, and usable touch/keyboard layouts.
9. **Verify offline and phone behavior.** Test production service-worker caching after first load, install metadata, reload/offline core flow, small-screen layout, keyboard paths, and accessibility basics. Record any real-device checks that cannot be performed in this environment.
10. **Run requested checks and deliver.** Run the full test suite, production build, dependency/license audit, and measured performance checks. Produce `dist/`, deployment instructions for static hosts, source archive, third-party notices, and a factual acceptance report listing passed, failed, and unverified criteria.

## Acceptance checks

- Confirmed availability alone contributes to definite attendance; undecided or contradictory items never do.
- Exact candidate windows require each included participant to cover the entire activity duration, honor date/day windows, and never round outward.
- Invalid dates and ambiguous times become visible issues rather than silently normalized values.
- Backup/restore round-trips event data and manual decisions; clear/delete controls work locally.
- All runnable automated checks and production build have fresh recorded output in the acceptance report.
- `dist/`, source files, dependency notices, deployment guide, and acceptance report exist; no public deployment or paid endpoint is used.
