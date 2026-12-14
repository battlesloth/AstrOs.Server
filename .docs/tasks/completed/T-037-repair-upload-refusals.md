# T-037: Refuse an upload that needs repair, and points on a disabled Maestro channel

<!-- File: .docs/tasks/completed/T-037-repair-upload-refusals.md (completed 2026-12-13; PR #162). Branch: feature/T-037-repair-upload-refusals, off the project branch feature/scripter-repair-wizard (PR --base feature/scripter-repair-wizard). PR title: "T-037: Refuse an upload that needs repair, and points on a disabled Maestro channel". -->

## Context

- **Project:** the 1.4.0 scripter repair wizard, fifth of six. PLAN.md § Scripter repair wizard, T-037's line; spec § Decisions (2026-12-02, the follow-up, and 2026-12-11).
- **Today, a deleted module.** `convertScript` loads through `getScript`, which throws for the missing channel row. The refusal is then `SCRIPT_CONVERSION_FAILED`, with the toast "it couldn't be prepared. Check the server log" (QA `scripts-page.md` case 20 pins it). The Modules page can't fix a deleted module, but opening the script now can. So the message should say "open the script to fix it" (Jeff, 2026-12-02).
- **Today, a type-changed channel.** Its upload isn't refused at all (checked 2026-12-05). `convertMaestroEvent` has no servo/digital branch, so a servo move goes to a digital output, and a digital on/off (saved as 2500 or 500, speed 0) goes out as a servo move. Its refusal says the same as a deleted module's (Jeff, 2026-12-11: fixing the script is the correct action).
- **Today, a disabled Maestro channel.** Its points are sent, and since AstrOs.ESP T-015 (ESP v1.3.0) the firmware ignores them. The script then plays without those moves, which is the partial play T-026 forbids. "Disabled" means "never moves" (Jeff, 2026-12-11). The server refuses such points as it does a disabled GPIO channel's (T-026), with the same "check the Modules page" message. Its spans are already skipped as `SPAN_CHANNEL_NOT_FOUND` (`script_converter.ts`, the `!maestroChannel.enabled` check); that is unchanged.
- **`SpanSkipReason` gets no new code** (seam session). A missing or type-changed channel refuses the whole upload, so its spans never reach the span path.
- **Needs:** T-034 (`getScriptAllowingMissing`, `channelState`). It comes after the wizard (Jeff), whose existence the new message relies on.
- **From T-034's pre-push review:** the claims that a deleted module fails the load first go stale here: `script_upload_problem.ts` (API), `scriptUploadProblem.ts` (Vue), `script_converter.ts` at the `getScript` call, "the converter" in `getScript`'s docstring (`script_repository.ts`), the deleted-module test's comment in `script_converter.integration.test.ts`, and QA `scripts-page.md`'s note on that test. Sweep all six.

## Contract (pinned — do not change)

- **`ScriptUploadProblem`** (`astros_api/src/scripting/script_upload_problem.ts`; append only) gains:

  | Code | When |
  |---|---|
  | `SCRIPT_CHANNEL_NEEDS_REPAIR` (`ChannelNeedsRepair`) | a script channel whose `channelState` is `missing` or `typeChanged` |

  It is one channel-level problem per such channel (`eventId: null`, `scriptChannelId` set), whatever the channel holds: points, spans, or nothing.
- **`convertScript`:**
  - It loads with `getScriptAllowingMissing`.
  - For each `missing` or `typeChanged` channel, it records `SCRIPT_CHANNEL_NEEDS_REPAIR` and converts none of that channel's events.
  - The rest converts as before. Any problem refuses the whole upload: T-026's 422 with nothing posted.
- **A point event on a `disabled` Maestro channel** is one `SCRIPT_CHANNEL_UNAVAILABLE` per event, as for a disabled GPIO channel's point (T-026). A `disabled` channel with no point events doesn't refuse the upload.
- **`SCRIPT_CONVERSION_FAILED`** keeps its other sites: a read failure other than a missing row, a module with no location id, or a throw.
- **Vue:**
  - The enum mirror gains the code, and the drift spec passes.
  - `useUploadRefusal` groups it, and both callers (`ScriptsView.vue`, `AstrosScriptTestModal.vue`) show, for 10 s, `upload_refused_repair`: "Script not uploaded: {count} channel(s) were deleted or changed type. Open the script to fix it". It shows once per refusal with a count above 0, beside T-026's other toasts.
- **Unchanged:** Run and Copy keep `getScript` (T-038 blocks Run in the UI). `SpanSkipReason` is unchanged.

## Task

- **API, TDD:**
  - The code; the converter's load and its two new problem sites.
  - Update both enum comments: the "1.4.0 plans its own code" text, and `ChannelUnavailable`'s list, which now includes a disabled Maestro channel.
- **Tests:**
  - Each new site in `script_converter.test.ts`.
  - A deleted Maestro module and a switched Maestro channel, through the real repository (`script_converter.integration.test.ts`); T-026's deleted-module test changes from `SCRIPT_CONVERSION_FAILED` to the new code.
  - The route's 422 (`api_server.script_upload.test.ts`).
- **Vue:** the mirror, the grouping, the i18n key and both callers' toasts, with specs.
- **QA:**
  - `scripts-page.md` case 20 (a deleted module) now expects the repair toast and the new code.
  - A new case for a type-changed channel, and one for a point on a disabled Maestro channel (the channel toast).
  - `scripter-script-test.md`: none needed. After the wizard, the scripter can't hold a broken channel at upload.

## Acceptance criteria

Ticked at the project review, 2026-12-14: the Verification run and the Implementation checklist record each one.

- [x] A `missing` and a `typeChanged` channel each record one `SCRIPT_CHANNEL_NEEDS_REPAIR` with its script channel id, even with no events, and convert none of their events.
  - Mutation: convert a type-changed channel's events.
- [x] A point on a `disabled` Maestro channel records `SCRIPT_CHANNEL_UNAVAILABLE` with its event id. A disabled channel with only spans, or none, uploads (its spans skipped as before).
  - Mutation: drop the Maestro `enabled` check on points.
- [x] A deleted module's upload answers 422 with the new code, not `SCRIPT_CONVERSION_FAILED`, through the real repository.
- [x] Vue shows the repair toast only when its count is above 0, on both callers. The drift spec passes.
- [x] QA plans updated.

## Out of scope

- Run, Copy, the badge: T-038.
- `convertCommand` (the scripter's channel Test). The slider still moves a disabled channel (Jeff, 2026-12-11: scripts only).
- A location with no controller, and a partial deployment's Run: PLAN.md § 1.4.0, "Every controller or none".
- `SERVO_TEST` validation (PLAN.md Backlog).

## Verification

- `cd astros_api && npx vitest run`; `npm run prettier:write && npm run lint:fix`; `npm run build`; smoke `npm run typecheck`.
- `cd astros_vue && npx vitest run`; `npm run format && npm run lint`; `npm run build`.
- **Bench, with Jeff:** the built API on a fresh copy of the QA database, with a board on ESP v1.3.0 (or `develop` with T-015).
  - Each new QA case: the toast, a 422 with the code, and no new `Saved /sdcard/scripts/<id>` on the ESP console.
  - Restored, the script uploads and plays whole.

## Implementation checklist

- [x] API tests first, watched failing: the unit tests' stubs move to `getScriptAllowingMissing`; `SCRIPT_CHANNEL_NEEDS_REPAIR` for a `missing` and a `typeChanged` channel (with points, with only a span, with no events, and a missing channel whose module is gone too: one problem, no `SCRIPT_CHANNEL_UNAVAILABLE`); a point on a `disabled` Maestro channel (`SCRIPT_CHANNEL_UNAVAILABLE`, ahead of its payload checks, the log naming the channel); a disabled Maestro channel holding only a span uploads. Integration: a deleted Maestro module and a switched Maestro channel. The route's 422.
- [x] API: the code; `convertScript` loads with `getScriptAllowingMissing`; the channel check runs before the module lookup; the Maestro `enabled` check on points. Comments: both enum comments, `uploadProblems()`, the `getScript` call, `getScript`'s docstring, the integration test's comment.
- [x] Mutations: convert a type-changed channel's events; drop the Maestro `enabled` check on points.
- [x] Vue: the mirror and the drift spec, `useUploadRefusal`'s repair group, `upload_refused_repair`, both callers' specs.
- [x] QA: `scripts-page.md` case 20 and its section's intro, new cases 22 (type-changed), 23 (disabled Maestro point) and 24 (restored), Covered by tests.
- [x] Verification's automated steps (API, Vue, smoke), the per-commit review, commit.
  - The per-commit review found nothing Critical. Fixed: four `script_repository.ts` comments that still said only the scripter's load uses `allowMissing` (Important); a test for a channel both disabled and type-changed (mutation-checked); the spec's "upload keeps the strict load" line struck through; `random-span-events.md`'s case references; the Backlog item case 20 cites. Left: `missingGpioChannelReason`'s "an unknown channel" fallback (unreachable since T-037, kept as a guard); the "deleted" wording of T-026's channel toasts (changed 2026-12-13, below); a Vue fixture giving `SCRIPT_CHANNEL_NEEDS_REPAIR` an `eventId` (grouping is by code).
- [x] T-026's two channel toasts say "disabled or can't be found", not "deleted" / "missing" (Jeff, 2026-12-13): a deleted module now gets the repair toast, which says "deleted", so the two toasts no longer both claim it. Specs watched failing first; `scripts-page.md` cases 16 and 23, `scripter-script-test.md` and `random-span-events.md` follow.
- [x] Pre-push review (`/pr-review-toolkit:review-pr` against the project branch, five agents); fixes.
  - Nothing Critical. Important, fixed (each new test mutation-checked):
    - No test had two channels needing repair, or a missing lane other than Maestro's. New: two missing channels are two problems; a missing generic serial, HCR, Kangaroo or I2C lane whose module is gone is `SCRIPT_CHANNEL_NEEDS_REPAIR` only.
    - Stale claims that the upload keeps the strict load or answers `SCRIPT_CONVERSION_FAILED`: PLAN.md's Backlog ("Spans that never reach the converter") and T-034's line; the spec's lines 54, 55, 72, 73, 92 and 93.
  - Minor, fixed:
    - The converter's state check names the states that convert (`Ok`, `Disabled`), so a state added later refuses (tested).
    - Tests: two points on a disabled Maestro channel are two problems; the repair warn line for `missing` too; an unknown channel type through the real repository; the load's missing-row warn asserted where `repoLogger.warn` was only silenced; every Vue code but `SCRIPT_CONVERSION_FAILED` gets its own toast.
    - Comments: `ScriptUploadProblem`'s header and `ChannelNeedsRepair` (a hand-edited type is missing too); `convertMaestroEvent`'s header; "reported by name"; two long comment lines; the route comment in `scripts_controller.ts`; `SpanSkipReason`'s "missing" (API and Vue).
    - QA: `scripts-page.md` case 21 restarts the API for case 22; case 23's firmware note; the covered-by-tests list (the GPIO-lane hand edit, the Test modal's single case); `random-span-events.md` case 15 step 9 runs before the Maestro point is added.
  - Deferred to PLAN.md's Backlog: a Maestro point on a lane with no Maestro channel is sent unchecked (hand edit only; the Contract keeps the rest converting as before); the Test modal's repair toast on a stale scripter tab.
  - Noted, no change:
    - The converter's three reads aren't one snapshot (a channel disabled mid-upload; milliseconds, as for GPIO since T-026).
    - The repair warn line has the lane id, not its label or the switch's direction.
    - `upload_refused_channel` counts a channel-level problem as one event (T-026's wording).
    - Type design: the problem helpers take any code; the drift spec pairs values, not names; two sources for "disabled" (GPIO map and Maestro channel); Vue never reads `eventId` or `scriptChannelId`.
    - No integration test for digital→servo or disabled-and-switched; each piece is pinned elsewhere.
    - T-038's `needsRepair` counts a disabled channel, which this code doesn't (T-038's Context decides it).
  - The fix pass's per-commit review: nothing Critical or Important. Fixed: the four non-Maestro missing-lane fixtures now match the stored rows (a UART or I2C lane's channel id is its module's; HCR is `AUDIO`; Kangaroo is `KANGAROO`/`KangarooX2Channel`) and assert the warn line; the unknown-type test asserts the load's warn; both enum comments cover a hand-edited type, the API's an unknown state; the Vue test's name; "names it" wording; the spec's lines 55 and 73; `random-span-events.md` step 9 gives the `DELETE`; case 21's restart command (`tee -a`).
- [x] Bench QA walk with Jeff (2026-12-13): `scripts-page.md` cases 20, 22, 23 and 24 all pass. Built API on a fresh copy (`/tmp/astros-t037`, migrated to `m012`); body's master on AstrOs.ESP `1.3.0-dev.201` (`9733d66`, T-015's last code commit), its console logged by me. Jeff uploaded from the Scripts page and read the toasts; I ran the `sqlite3` steps and read the API log, body's console and each refusal's reply (`curl` with a short-lived token: a refused upload sends nothing).
  - 20, a lane on a deleted channel: the repair toast alone; `422` with one `SCRIPT_CHANNEL_NEEDS_REPAIR`, `eventId` `null` and the lane's id; the load's missing-row warn, the converter's `MaestroChannel qa-gone is missing` line and the summary, no `Exception converting script`; no new save on body.
  - 22, `Channel 7` switched to digital: the same toast and reply; `… is typeChanged: open the script to repair it`, with no missing-row warn (the row is there); no new save.
  - 23, `Channel 7` disabled: the channel toast, no repair toast; `422` with one `SCRIPT_CHANNEL_UNAVAILABLE` naming the 16.0 s point and the lane, no `skipped`; the point's `is disabled` warn and the lane's three span skips (logged last event first), summary `1 problem(s)`; no new save.
  - 24, restored: the green toast and `Saved /sdcard/scripts/s1796515Cub`, its payload byte-for-byte the preconditions' upload. Run: `Events loaded: 23`, the point in the `Loaded:` line as `1|4000|1|7|50|0|0`, the lane's spans started at 10.0 s and 14.0 s.
  - Plan fixes from the walk: cases 20 and 22–24 rewritten as numbered steps with `Pass`/`Fail` lines (Jeff: the generated page was a wall of prose); case 24's last step no longer expects the console to show the point play (point moves aren't logged since AstrOs.ESP T-011), it checks the `Loaded:` line and the span timing instead.
- [x] Close out: task file to `completed/`, PLAN.md checkbox, Status and Log.
