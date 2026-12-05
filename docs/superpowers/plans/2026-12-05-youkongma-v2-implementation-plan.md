# 有空嗎 V2 Semantic Parsing and Matching Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Execute each task in order, using TDD and keeping the ledger current.

**Goal:** Let people set the event date range and duration, paste group replies, clarify only unresolved details, and receive every interval where all named participants can attend the full event.

**Architecture:** Keep the static React/TypeScript/Vite PWA and deterministic local processing. Parse statements into traceable facts with explicit/contextual/confirmed certainty; derive availability and exact duration-qualified windows from those facts. Persist confirmations compatibly and keep the main workflow to date range, duration, paste, clarify, results.

**Tech Stack:** Existing TypeScript, React, Luxon, Dexie, Zod, Vitest and Playwright. No paid service, remote AI, new dependency, or external processing.

**Spec:** `docs/superpowers/specs/2026-12-05-youkongma-v2-spec.md`

## Global Constraints

- Keep all pasted text and schedule data on the user's device.
- Never count unresolved, possible, conflicting, or unknown affected time as confirmed availability.
- The selected date range and event duration are explicit required inputs; parsed values may prefill only after user confirmation.
- “1.後” means “1點後”; only ask whether 01:00 or 13:00 and the end boundary when context cannot resolve them.
- A result must include every required participant for the full integer-minute event duration.
- Preserve legacy event data, export/backup/restore and GitHub Pages project deployment.
- Do not claim general-language comprehension or accuracy beyond measured annotated data.

## Review Focus

- Month-scoped date lists must stay within the selected year/range; list ordering must not imply a year rollover.
- Positive and negative clauses for different dates must not become a whole-message conflict.
- 24-hour clocks must not receive a second AM/PM conversion; “中午11:00～18:00” stays 11:00–18:00.
- Uncertain subranges must block only affected time and must not be erased by a wider positive range.
- App edits after analysis must invalidate stale results so users cannot copy/export old availability.
- Activity duration and a participant's own stay limit must be applied independently.

---

### Task 1: Add context-aware, statement-level Chinese availability parsing

**Files:**
- Modify: `src/core/types.ts`
- Modify: `src/core/parser.ts`
- Modify: `src/core/chat.ts`
- Modify: `src/core/ingest.ts`
- Test: `tests/parser.test.ts`
- Create: `tests/semantic-availability.test.ts`

**Interfaces:**
- Add `ParseContext` with selected range, IANA timezone, optional message reference date, daily bounds, cross-midnight policy and per-analysis confirmed language conventions.
- Add `SemanticFact` with participant/source span, date scope, availability polarity, optional start/end, optional personal duration limit, certainty (`explicit | contextual | confirmed | unresolved`) and unresolved field names.
- Add `ParseResult.facts` while keeping `intervals` and `issues` as compatible projections for existing callers.
- Add `analyzeAvailability(text, context)` as the parser entry point; keep `parseAvailability(text, ParserOptions)` as a compatibility wrapper.

**Steps:**
1. Add RED tests for the three screenshot statements, “1.後”, shared-month date lists, “都行”, date-specific positive/negative clauses, 24-hour times with period words, and an uncertain subrange.
2. Run `npx vitest run tests/semantic-availability.test.ts tests/parser.test.ts`. Expected: new tests fail on missing list dates, incorrect “1.後”, over-broad conflicts, or wrong certainty.
3. Implement normalization with source preservation, statement/date/time association, month-list expansion against the selected range, Taiwan dot-hour recognition, clause-scoped polarity, 24-hour guardrails, and precise unresolved facts.
4. Re-run the same tests. Expected: each explicit statement produces only its intended dates and intervals; ambiguous “下午到晚上” is unresolved only for endpoints.
5. Run `npm test`. Expected: existing parser suite remains green except tests whose asserted product behavior intentionally changes; update those only with a documented V2 rationale.

---

### Task 2: Preserve partial facts, corrections, references and scoped uncertainty

**Files:**
- Modify: `src/core/ingest.ts`
- Modify: `src/core/chat.ts`
- Modify: `src/core/models.ts`
- Modify: `src/core/schemas.ts`
- Test: `tests/ingest.test.ts`
- Test: `tests/chat.test.ts`
- Create: `tests/semantic-ingest.test.ts`

**Interfaces:**
- Ingestion accepts `ParseContext` and returns participants, source messages, facts, unresolved questions and compatibility intervals.
- Each issue/question points to source message and only blocks its affected dates/time.
- Corrections replace facts only when a target is identifiable; unresolved references remain unresolved.

**Steps:**
1. Add RED tests for a line with a known date list plus unclear daypart, “除了31都可以”, “31不行，其餘日期都行”, clear local corrections, “我跟阿明一樣”, and positive availability containing an uncertain or busy subrange.
2. Run `npx vitest run tests/semantic-ingest.test.ts tests/ingest.test.ts tests/chat.test.ts`. Expected: unaffected facts remain; uncertain ranges do not erase whole days or create false full-day availability.
3. Implement fact-scoped aggregation and a single consolidated clarification per source phrase.
4. Re-run the same tests and `npm test`. Expected: all unaffected existing ingestion behavior remains compatible.

---

### Task 3: Calculate exact duration-qualified all-participant windows

**Files:**
- Modify: `src/core/common-availability.ts`
- Modify: `src/core/scheduling.ts`
- Modify: `src/core/intervals.ts`
- Modify: `src/core/models.ts`
- Modify: `src/core/schemas.ts`
- Test: `tests/common-availability.test.ts`
- Test: `tests/availability.test.ts`
- Test: `tests/performance.test.ts`

**Interfaces:**
- Add `findMatchingWindows(participants, constraints)` returning complete common intervals and legal start bounds.
- Extend participant scheduling data with an optional, scoped `maxDurationMinutes`; absence means no personal stay limit.
- Existing `findCandidateSlots` remains a compatibility adapter and must not create partial-attendance results in the primary result path.

**Steps:**
1. Add RED tests for durations 120/300/301, exactly equal intervals, 119/120-minute boundaries, non-grid start 13:07–16:12 for a 90-minute event, busy/uncertain gap subtraction, cross-midnight bounds, and a participant who can stay only two hours.
2. Run `npx vitest run tests/common-availability.test.ts tests/availability.test.ts tests/performance.test.ts`. Expected: current code fails duration and personal-limit cases.
3. Implement interval merging/subtraction, full required-member intersection, personal limit filtering, then duration filtering and legal start range calculation.
4. Add fast-check properties: every returned legal start is inside one common interval, every event end is within it, and no affected blocked range overlaps the event.
5. Re-run the focused tests and `npm test`. Expected: every result satisfies all interval invariants, including exact equality.

---

### Task 4: Build the compact date-duration-paste workflow and clarifications

**Files:**
- Modify: `src/App.tsx`
- Modify: `src/styles.css`
- Modify: `src/quick-input.css`
- Modify: `src/core/models.ts`
- Modify: `src/core/schemas.ts`
- Test: `tests/e2e/app.spec.ts`
- Test: `tests/quick-input.test.ts`

**Interfaces and behavior:**
- The main form has required start/end date, event duration in minutes (hour/minute input and common presets), paste field and primary action.
- Date range and duration have explicit confirmation state; provisional parser suggestions cannot enable analysis.
- Use the exact guide text from the spec; button says “找出符合時長的共同時段”.
- Before analysis, hide empty participant cards, manual forms, candidate grids, heatmap and export toolbar.
- After analysis, show member count and expandable member list, one concise question per source phrase, full matched windows, and one-click copy. Other preserved tools stay under “更多”.
- Editing input or constraints marks results stale and disables old copy/export until recalculated.
- Keep footer name as plain text followed by accessible Bilibili and YouTube icons.

**Steps:**
1. Add RED desktop/mobile E2E tests for mandatory range/duration prompts, the three-step guide, matching-only results, a consolidated “下午到晚上” question, per-source confirmations, stale result invalidation and copy output.
2. Run `$env:CI='true'; npm run test:e2e -- --grep "v2 compact workflow"`. Expected: the tests fail against the previous setup-first/paste-first interface.
3. Implement the compact single-page flow, precise clarification cards, and accessible controls.
4. Re-run focused E2E tests. Expected: desktop and Pixel 7 flow work without horizontal overflow.
5. Run `npm run typecheck` and `npm test`. Expected: no type errors and all unit tests pass.

---

### Task 5: Persist decisions compatibly and update product/help/export behavior

**Files:**
- Modify: `src/storage/db.ts`
- Modify: `src/storage/backup.ts`
- Modify: `src/import-export/export.ts`
- Modify: `src/App.tsx`
- Modify: `README.md`
- Modify: `docs/PARSING_RULES.md`
- Modify: `docs/TEST_PLAN.md`
- Modify: `public/manifest.webmanifest`
- Modify: `index.html`
- Modify: `public/sw.js`
- Test: `tests/storage.test.ts`
- Test: `tests/import-export.test.ts`

**Steps:**
1. Add RED tests for loading V1.0.1 IndexedDB/JSON data, persisting a confirmed daypart convention, invalidating only affected decisions after source/range/timezone edits, retaining decisions after duration-only changes, and export/restore consistency.
2. Run `npx vitest run tests/storage.test.ts tests/import-export.test.ts`. Expected: legacy records still load while V2 decisions are validated and preserved.
3. Add an IndexedDB migration only for the new confirmation/fact fields; keep old backup imports backward compatible.
4. Make copy/export use the same matching-window model and selected event duration.
5. Update help, rules and mobile guidance; update service worker cache strategy to associate cached shell/assets with build output and clean old versions.
6. Re-run focused tests, `npm test`, `npm run typecheck`, and `npm run build`. Expected: compatibility checks and production build pass.

---

### Task 6: Add a diverse annotated corpus, run full acceptance and prepare release

**Files:**
- Create: `tests/fixtures/semantic-corpus.ts`
- Create: `tests/semantic-corpus.test.ts`
- Modify: `tests/e2e/app.spec.ts`
- Modify: `docs/ACCEPTANCE_REPORT.md`
- Create: `docs/V2_MOBILE_GUIDE.md`
- Create: `outputs/youkongma-v2-codex-prompt.txt` only if user-facing output location is available within this checkout; otherwise keep the supplied prompt in thread outputs.

**Steps:**
1. Create at least 150 materially distinct, labeled scheduling utterances; reserve at least 50 examples as a versioned held-out set. Mark them as synthetic/manual design unless real people independently labeled them. Do not count punctuation permutations as independent cases.
2. Add separate metrics for complete-parse coverage, exact accepted-fact precision, confirmation rate, and false clarification rate. Report numerator/denominator; do not promise 99% from an unrepresentative sample.
3. Run `npm test`, `npm run typecheck`, `npm run build`, `npm run licenses`, and `$env:CI='true'; npm run test:e2e`. Expected: all tests pass, desktop/mobile/Offline workflows pass, licensing unchanged unless dependencies changed.
4. Run the 50 participants × 31 days benchmark and record machine/data scope.
5. Verify V2 screenshot cases and 120/300/301-minute behavior through actual UI, verify no stale results can export, and verify latest Pages source receives updated shell at normal URL.
6. Update acceptance and mobile/help docs with exact achieved metrics and remaining limitations.
7. Prepare source+dist ZIP, dist ZIP, deployment guide and acceptance report. Deploy to the already-authorized GitHub Pages only after all verification has passed; check Actions result and public page content.

## Commit cadence

At each task's end, run the named task tests, `git diff --check`, and commit only that task's code/tests/docs with a descriptive message. Task briefs and the ledger remain ignored worktree artifacts.

## Final acceptance

Every screenshot phrase, explicit boundary case, participant limit, uncertainty-blocking case, legacy import, clipboard result and mobile workflow named in the spec has a test. Test and build outputs are read in this session. The public page and latest offline shell are confirmed after deployment; no claim is made for untested real-device or natural-language coverage.

