# Paste First Quick Statistics Plan

**Goal:** Let a user paste group replies and immediately see the exact confirmed interval shared by every parsed participant.

**Architecture:** Resolve an optional date-range header from pasted text, or infer a range only from explicit dates. Keep the existing parser and review flow, calculate raw confirmed intersections separately from activity-length candidates, and move optional event settings behind a disclosure.

**Tech Stack:** Existing React, TypeScript, Luxon, Vitest, and Playwright setup.

**Spec:** Existing product requirements in README.md and docs/.

## Global Constraints

- Unclear or unconfirmed availability must not count as confirmed.
- No network service or paid API is introduced.
- Preserve local storage, imports, exports, mobile behavior, and existing scheduling features.

## Review Focus

- A missing range with no explicit dates must ask for a date range rather than reuse a stale default.
- Yearless ranges crossing New Year must resolve consistently.
- Unavailable exclusions and possible intervals must not create false exact overlap.
- Re-pasting replaces the previous parsed group and marks each current participant required.
- A user can still reach advanced date, duration, timezone, and reference-date settings.

## Tasks

1. Add tests for paste date-range extraction/inference and exact intersection, then implement the two pure helpers.
2. Make the paste box the first action, infer dates, calculate exact all-person overlap, and retain advanced settings behind a disclosure.
3. Update user guidance and end-to-end coverage; run the existing unit, browser, typecheck, and production-build checks.
