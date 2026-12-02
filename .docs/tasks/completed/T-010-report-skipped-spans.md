# T-010: Report skipped spans on upload

<!-- File: .docs/tasks/completed/T-010-report-skipped-spans.md. Branch: feature/T-010-report-skipped-spans. PR title: "T-010: Report skipped spans on upload". -->

## Context

- **Found by:** the T-008 pre-push review. PLAN.md § Random span events lists it as T-010 (Jeff, 2026-10-29: before Phase B).
- **Today:** when the converter can't send a span (`ScriptConverter`'s `randomSpanCommand` returns reasons, or the conversion throws), it sends `0|delta|0` in the span's place and logs a `warn`. `uploadScript` still answers `{ message: 'success' }`, and the UI turns green, so nobody sees that the span won't play.
- **The wire rule (Jeff, 2026-11-27):** the server sends enumerated codes, not English or request text. T-013's refusal codes follow the same rule.

## Contract (pinned — do not change)

- **`SpanSkipReason`** is an enum in `astros_api/src/scripting/span_skip_reason.ts`, with `SCREAMING_CASE` string values:

  | Code | When the converter skips |
  |---|---|
  | `SPAN_PAYLOAD_INVALID` | the payload isn't an object |
  | `SPAN_CHANNEL_NOT_FOUND` | no GPIO channel, UART module or Maestro channel for the span |
  | `SPAN_PARAMETERS_INVALID` | `randomSpanProblems` found a broken rule |
  | `SPAN_UNSUPPORTED_SUBTYPE` | a span on a sub-type without span support |
  | `SPAN_CONVERSION_ERROR` | the conversion threw |

  The `warn` line keeps today's detail (the reason strings) for the log only.

  **Amendment (Jeff, 2026-12-01, pre-push review):** `SPAN_CHANNEL_NOT_FOUND` means no usable channel, which is fixed on the Modules page. It covers a GPIO channel that is missing or disabled; a missing UART module; a Maestro channel that is missing or **disabled** (the firmware refuses such a span with `DISABLED_CHANNEL`, so it is now sent as a no-op and reported); and a GPIO channel number or UART `idx` that isn't an integer ≥ 0. `SPAN_PARAMETERS_INVALID` is `randomSpanProblems`' broken rules only.
- **`ScriptConverter#skippedSpans(): readonly SkippedSpan[]`** returns the spans skipped by the last `convertScript` call.
  - `SkippedSpan = { eventId: string; scriptChannelId: string; reason: SpanSkipReason }`.
  - `convertScript`'s signature is unchanged.
- **`GET /api/scripts/upload?id=`** answers `200 { message: 'success', skipped: SkippedSpan[] }`.
  - `skipped` is always present, and empty when nothing was skipped. The change is additive.
  - Every other response is unchanged.
- **Vue:**
  - `stores/scripts.ts` `uploadScript` returns `{ success: true, skipped }`.
  - When `skipped` isn't empty, `ScriptsView.vue` and `AstrosScriptTestModal.vue` show warning toasts from `enUS.json`, with counts. The upload itself still counts as successful.
  - **Amendment (Jeff, 2026-12-01, pre-commit review):** the spans are grouped by reason, and each group with a count above 0 gets its own warning:
    - `SPAN_CHANNEL_NOT_FOUND`: "{count} random span(s) won't play: their channel is disabled or missing. Check the Modules page". A GPIO channel disabled after the save is fixed on the Modules page, not in the script.
    - Every other code, including one Vue doesn't know: "{count} random span(s) won't play: open the script to fix them" (the original text).
    - Vue mirrors `SpanSkipReason` (`enums/spanSkipReason.ts`), with a spec that reads the API source.
    - Toasts draw above DaisyUI's open modal (Jeff, same review), so the Test modal's warning isn't dimmed behind its backdrop.

## Task

- **API:** the enum; collect the skips in `ScriptConverter` (each skip path tags its reason); reset them at the start of every `convertScript`; the `uploadScript` reply.
- **Tests:** `script_converter.test.ts`:
  - each reason, from a staged span;
  - none for a valid span;
  - reset between calls;
  - the reply shape, in the upload route's test.
- **Vue:** the store, both toasts, and the i18n key, with store and view specs.
- **QA:** `.docs/qa/random-span-events.md` gains a case: a span made invalid by SQL, then uploaded, gives the warning toast and a `skipped` entry.

## Acceptance criteria

- [x] Each `SpanSkipReason` is reported for its case; a valid span reports nothing; and `skipped` resets between conversions.
  - Mutation: drop the reset, and the test fails.
- [x] `uploadScript` answers with `skipped`.
- [x] The Vue store and views show each group's toast only when its count isn't zero (amended 2026-12-01).
- [x] The QA case is added.

## Out of scope

- Skipped Maestro point events (a point without a numeric `position`). Same mechanism, but not a span; Backlog. Points on a disabled Maestro channel are still sent, as before.
- A converter throw outside the span path, which empties every controller's upload (spec § Backlog notes).
- Showing per-span detail in the UI. The counts are enough: the scripter's dialogs (T-022) prevent invalid spans, and the channel warning says where to look for the rest (amended 2026-12-01).
- ~~The Test modal ignoring a failed upload~~: folded in (Jeff, 2026-12-01, pre-push review). The store never throws, so the modal's `catch` was dead and a failed upload stayed on "Uploading…"; it now marks each assigned location Failed (PLAN.md Backlog line, closed by this task).

## Verification

- `cd astros_api && npx vitest run`; `npm run prettier:write && npm run lint:fix`; `npm run build`; smoke `npm run typecheck`.
- `cd astros_vue && npx vitest run`; `npm run format && npm run lint`; `npm run build`.
- **By hand on a dev DB copy:**
  1. Insert a span with `minGapMs` below the floor (SQL), and upload it.
  2. Expected: the reply carries `skipped: [{ …, reason: 'SPAN_PARAMETERS_INVALID' }]`, the toast shows, and the log has the `warn`.

## Bench and QA results (2026-12-02, with Jeff)

Rig: master (body, 24-channel Maestro) and padawan Ashoka (core) on ESP `1.3.0-dev.177` / `1.3.0-dev.178`, over `/dev/ttyUSB0`. The API was built from this branch (`aacd24d9`) and run with `npm run start` on a copy of the T-015 walk database (`/tmp/astros-t010-qa`); Vue was the dev server. `T-008 QA` was built in the UI, and its spans were inserted by SQL as in cases 8–9. The conversion printer matched case 9's expected strings.

- **By-hand Verification:** passed. With case 9's bad span (`minGapMs` 10), `curl` of the upload route answered `{"message":"success","skipped":[{"eventId":"qa-t008-bad-span","scriptChannelId":"a321548a-…","reason":"SPAN_PARAMETERS_INVALID"}]}`, the toast showed, and the log had the `warn`. After the bad span was deleted, the same call answered `"skipped":[]`.
- **`random-span-events.md` case 15:** passed, steps 1–13.
  - 1 warning, then 2 warnings.
  - The Test modal's warning drew above the backdrop and its ✕ closed it; the statuses reached Success and Run enabled. At 390 × 844 the warning was closable and timed out.
  - Both span rows survived the scripter's save.
  - The disabled `QA gpio 2`: 2 script and 1 channel warnings, with `GPIO channel 1 (…) is disabled`.
  - The disabled Right Pan: 1 script and 2 channel warnings, with `Maestro channel 1 (…) is disabled` instead of the `minMove` rule, so the check order holds.
  - After the restore: no warning and no skip line.
- **`scripter-script-test.md` rejected upload:** passed. The upload URL was blocked in DevTools, so the save landed and the upload never reached the API. The status line, Body and Core read Failed, and Dome kept Not Assigned.
- **Found during the walk (not T-010):**
  - **The scripter can't open a script that uses a disabled channel** ("Failed to load script: Cannot set properties of undefined (setting 'available')"). `getGpioScriptResources` leaves disabled channels out, and `useScriptResources.setChannelAvailability` asserts each script channel's resource exists. Case 15 left `QA gpio 2` disabled; its step 11 now re-enables it. Recorded in the PLAN.md Backlog.
  - The QA plan started the API with `start:tsx`, which can't load the serial worker, so the Modules page hung on "syncing controllers". The Upload report section now says to run the built server.
  - After the bench was powered on, the Modules page's registration sync timed out once ("Failed to sync controllers, using cached values"), though both controllers answered polls. Not investigated: T-010 doesn't touch that path.

## Implementation checklist

Builder's choices (2026-12-01):

- ~~A GPIO channel number or UART `idx` that isn't an integer ≥ 0 is tagged `SPAN_PARAMETERS_INVALID`~~: superseded by the pre-push amendment (`SPAN_CHANNEL_NOT_FOUND`). The channel checks now run before the span rules, so a span with both problems logs only the channel one.
- `randomSpanCommand` returns the command or a `SpanSkipCause` (`{ reason, details }`). The details are the existing log strings, so the `warn` line doesn't change.
- `skippedSpans()` hands out the array of the last call, and `convertScript` replaces it instead of emptying it, so a list already read isn't changed by the next call.
- ~~Vue doesn't mirror `SpanSkipReason`~~: superseded by the amendment, which makes Vue read the reason. A reply without `skipped` counts as none, as T-014's sync does.
- The warnings stay up 10 s, like T-014's sync warnings: they are the only sign that a span won't play. The grouping, and the only use of both keys (`scripts_view.upload_skipped_spans`, `…_channel`), are in `composables/useSkippedSpansWarning.ts`, which both callers use.
- `convertScript` empties the list when it throws (pre-commit review): it returns an empty map then, and the upload sends every controller an empty script, so a partial list would report a count of spans "skipped" when nothing plays. The throw itself stays out of scope (Backlog).
- A failed upload marks only the assigned locations Failed in the Test modal; an unassigned one keeps "Not Assigned" (the dead `catch` had marked all three). The modal then ignores later acks: writing the failure into the store instead would map to `FAILED`, which the sum-based completion check counts as done, enabling Run. It also disables Run itself, since acks that all arrived while the request was pending have already enabled it (PR #145 review). The no-`scriptId` branch marks Failed the same way.
- ~~To check in the QA walk: the toast's layering under the open modal~~: the review confirmed the warning drew behind the backdrop; the container is now `z-[1000]` (Jeff).

- [x] RED → GREEN: `SpanSkipReason` and `SkippedSpan`; `skippedSpans()` reports each reason from a staged span (`script_converter.test.ts`), nothing for a valid span, every skip in a script, and a reset between calls. Mutations: drop the reset; empty the list in place instead of replacing it
- [x] RED → GREEN: `uploadScript` answers `{ message: 'success', skipped }` (route test)
- [x] RED → GREEN: the store returns `skipped` (empty when absent); `ScriptsView` and `AstrosScriptTestModal` warn only when it isn't empty. Mutation: drop the empty check
- [x] i18n keys; QA case 15 in `.docs/qa/random-span-events.md`
- [x] Pre-commit: API, Vue and smoke gates; code review (2026-12-01): nothing Critical or Important. Jeff's calls: the channel warning (contract amendment, with the Vue enum mirror and its drift spec) and toasts above modals. Fixed: the list emptied when `convertScript` throws; the route test asserts the warn line; the disabled-GPIO case reports `SPAN_CHANNEL_NOT_FOUND` through the real repository; `convertRandomSpanEvent` private; `SPAN_UNSUPPORTED_SUBTYPE` noted as unreachable from an upload (the repository drops those rows). Each behavioral fix mutation-checked (the reset on throw, the warn line, the disabled-GPIO reason), and the grouping (no channel group, unknown codes to the channel text, a Vue enum member dropped). Kept: the keys under `scripts_view.*` (both callers are script-upload UI)
- [x] Pre-push `/pr-review-toolkit:review-pr` (2026-12-01, five agents): nothing Critical. Jeff's calls: a disabled Maestro channel and a bad GPIO channel number / UART idx are `SPAN_CHANNEL_NOT_FOUND` (contract amendment); the Test modal's failed upload folded in; toasts stay at the bottom, with a phone-height QA check. Fixed: the shared repository maps in the converter unit tests (a second conversion on one converter ran with no modules, so the reset test's second half was vacuous; the tests now check the commands too); the route test's clean path checks the span was deployed (on body, the seeded controller); every non-object payload; the store's empty and malformed replies and failure shape; the Scripts page's failure branch; the converter's catch log (`{ err }`, and the empty-script consequence); the toast container's `aria-live`; the API enum's keys in PascalCase and `SpanSkipCause` (type review); comment and QA doc drift (a converter throw sends every controller an empty script, not nothing). New tests failed first (RED); the surviving mutations from the test review (`reply?.`, a non-array list, a warning on failure, the modal marking an unassigned location) now fail. Backlog: spans that never reach the converter, the Vue wire types' open set. Fix-pass review (2026-12-01): fixed the channel-before-rules order, now pinned by three tests (each mutation caught); a late ack after a failed upload no longer turns the modal to "Upload Complete." with Run enabled; the no-`scriptId` branch; a false PLAN Backlog bullet (a gone Maestro channel row throws in `getScript`, it isn't dropped); the toast region not atomic (`role="status"` implied atomic, so every visible toast was re-read); QA wording
- [x] By-hand Verification on a dev-DB copy; QA walk with Jeff (2026-12-02, all passed; see results)
- [x] PR #145 review (Copilot, 2026-12-02): a failed upload left Run enabled when every assigned location had acked while the request was pending (a stale ack from a cancelled run can do this). `markUploadFailed` now disables Run; the new modal test failed first, and its precondition pins that the acks alone completed the run and enabled Run. Code review of the fix: nothing Critical or Important; fixed the watcher comment, which called every ack after a failed request stale (the server posts before it replies, so a lost reply can follow a real post)
- [x] PLAN.md close-out at merge (PR #145, merged 2026-12-02)
