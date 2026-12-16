# T-025: Convert random spans when swapping GPIO and Maestro digital channels

<!-- File: .docs/tasks/completed/T-025-span-channel-swap.md. Branch: feature/T-025-span-channel-swap. PR title: "T-025: Convert random spans on channel swap". -->

## Context

- **Spec:** `.docs/specs/20261022-0748-random-span-events-design.md` § Scripter / Channel swap.
- **Project:** PLAN.md § Random span events, Phase B. Needs T-022.
- **Today:** `useEventConverter` converts point events between ESP GPIO and Maestro digital channels. It throws "Converting random spans between channel types is not supported yet" for any span (T-007), so swapping a channel that has a span fails.

## Contract (pinned — do not change)

- **ESP GPIO ↔ Maestro digital (`isServo = false`):**
  - spans convert, keeping their `time`, `endTime` and gaps;
  - `RandomGpioEvent { minGapMs, maxGapMs }` ↔ `RandomMaestroEvent` with the target channel's `channel`, `isServo: false`, the same gaps, and the other fields at 0 / `null`.
- **Gap floors:** both kinds share the 0.02 s floor, so no gap changes. A span whose gaps are valid on one side is valid on the other.
- **Every other pair** (servo ↔ anything, and other module types) keeps today's behaviour: it throws for unsupported pairs. A Maestro servo span is never converted.
- **Overlap:** a swap moves a channel's events as they are. It doesn't re-check overlap, because the target lane gets exactly the source lane's events.
- **In place (amended 2026-12-05, Jeff):** a conversion rewrites each event object in place (`moduleType`, `moduleSubType`, `endTime`, the payload) and returns the same map, keeping `id`, `scriptChannel` and `time`. The timeline's boxes hold the store's own event objects. A drag or edit writes to them, and Save sends the store's copy. When the converter built new objects, the boxes kept the old ones after a swap, so any drag or edit on the swapped lane was lost on Save, for points too. Every check runs before the first write, so a conversion that throws changes nothing.

## Task

- **`composables/useEventConverter.ts`:** convert spans per the Contract, and drop the blanket span throw for the GPIO ↔ digital pair. Convert in place (Contract, amended 2026-12-05).
- **Specs:** `useEventConverter.spec.ts`:
  - each direction keeps the times and gaps;
  - the payload fields;
  - a servo span still throws;
  - mixed lanes of points and spans;
  - the same map and event objects come back, rewritten, and a conversion that throws leaves them untouched.
- **QA:** `.docs/qa/random-span-events.md` gains a swap case.

## Acceptance criteria

- [x] Both directions convert spans as pinned (spec), and a servo span still throws.
- [x] Both directions convert in place (spec): the same objects come back, and a throw changes nothing.
- [x] Mutation: drop the gap copy, and the spec fails.
- [x] By hand: swap a lane with a GPIO span to a Maestro digital channel and back, saving and uploading each time. There's no 400 and no span-skip warning. (QA walk 2026-12-06; the upload after swapping back wasn't run, and body's ack wasn't checked: see the checklist.)
- [x] By hand: after a swap, drag a span and edit a point on the swapped lane, save and reload. Both changes stay.
- [x] The QA case is added.

## Out of scope

- Servo span conversion (not in the spec).
- Any change to the swap dialog.

## Verification

- `cd astros_vue && npx vitest run`; `npm run format && npm run lint`; `npm run build`.
- The by-hand swap above, on a dev DB copy.

## Implementation checklist

Notes (2026-12-05, at start):

- The swap dialog only pairs channels of the same `ScriptChannelType` (`swapChannels` looks both resources up with one `chType`). So the only cross-sub-type pair the dialog offers is ESP GPIO ↔ Maestro digital (both `GPIO` lanes). Servo lanes come only from Maestro servo channels (`getI2cScriptResources` gives a PWM board no scripter channel), so a servo swap is Maestro ↔ Maestro and passes through unconverted. With data the API saved, the converter's servo guards can't be reached through the dialog; they stay, per the Contract. (Corrected 2026-12-05 from the pre-push review: this note first named a "servo ↔ another servo sub-type" swap, which doesn't exist.)
- `convertEventsForChannelType` keeps its signature: it gets the source sub-type and the target channel. It spots a Maestro servo span in two ways:
  - GPIO → Maestro: the target `MaestroChannel.isServo` is true and the lane holds a span. It throws, and points keep converting as today.
  - Maestro → GPIO: a span whose payload says `isServo: true`. It throws. The payload's copy is the only servo signal the converter has, and a script whose channel switched servo↔digital doesn't open (today its load fails in `applyScript`; the 1.4.0 repair wizard will handle it).
- Every other pair keeps today's order: a lane with a span throws the span error, and a lane of points throws "not supported".
- Found while building (traced in code; Jeff chose convert in place, 2026-12-05): the timeline gets the store's event objects (`ScripterView.vue`, `Object.values(sc.events)`), a drag writes `box.scriptEvent.time` (`useEventBoxes.ts`), and Edit only redraws, so both rely on sharing those objects. The swap assigned the converter's new objects (`scripter.ts` `updateChannelValues`), and the timeline only renamed the lane, so its boxes kept the old objects. Contract amended: convert in place.
- Per-commit review (2026-12-05): no Critical or Important findings. Minors folded in:
  - every payload is built before the first write (`rewriteInPlace`), so even a missing payload leaves the lane's events as they were (the lane itself is already re-pointed: PLAN.md Backlog);
  - the shared `isSpanEvent`;
  - the servo-points test asserts the converted point;
  - a store spec pins in-place conversion through `swapChannels`, both paths;
  - QA wording;
  - the PLAN.md Backlog lines on swap throws.

Steps:

- [x] RED: spec each direction (times, gaps, payload fields), a mixed lane each way, the round trip, both servo guards, GPIO points to a Maestro servo channel still converting, and a span on another pair still throwing; watch them fail
- [x] GREEN: convert spans in `useEventConverter.ts`, guard the servo side, and keep the span throw for other pairs
- [x] RED → GREEN: convert in place (Contract, amended 2026-12-05): the same map and objects come back, and a throw leaves them untouched
- [x] Mutation: drop the gap copy in each direction, and each servo guard; the spec fails each time
- [x] QA: a swap case in `.docs/qa/random-span-events.md`, steps against the lanes configured in the QA DB
- [x] Pre-commit: format + lint, `npm run build`, `npx vitest run`, per-commit review
- [x] By hand on a dev-DB copy: swap a GPIO span lane to Maestro digital and back, saving and uploading each time (no 400, no span-skip warning); after a swap, drag a span and edit a point on the swapped lane, save, reload: both changes stay
  - 2026-12-05, without the upload: headless Chromium against `start:tsx` on a QA-DB copy, through the real swap dialog. QA gpio → CH 1 Relay, then a body drag (5–10 → 4–9 s) and the 12 s point set High, saved (200) and reloaded: the rows are 104 with the span at 40–90 ds and the point at 2500. Back to QA gpio, with a drag (→ 5–10 s) and the 2 s point set Low: the rows are 301, `{"minGapMs":20,"maxGapMs":1000}` at 50–100. No console errors, no failed requests. Contrast: the same run on the copy-based converter (before the amendment) saved the pre-drag times and the unedited points both ways.
  - 2026-12-06, the uploads: in the QA walk below.
- [x] Pre-push review (`/pr-review-toolkit:review-pr`, five agents, 2026-12-05): no Critical findings. Important, fixed:
  - the docs named a swap that doesn't exist (Maestro servo ↔ PWM board); fixed in this file, PLAN.md and the QA plan;
  - the missing-`endTime` test asserted only `endTime` (now the whole event, both directions);
  - nothing pinned a servo span lane passing through to another Maestro servo channel.
  Minors folded in: JSDoc on the converter, `toSubType` → `toChannel`, comments narrowed to "a missing payload", a two-span servo guard test, the pass-through test checks the events, swap-and-back and Save-after-swap store tests, availability after a swap, doc wording. Pre-existing hazards went to the PLAN.md Backlog (servo points on a cross-type swap, three High thresholds, unchecked payload shapes, the timeline's quiet swap failure, frontend event types), and the half-done-swap fix now proposes a prepare/commit split.
- [x] QA walk with Jeff: cases 35–37, with the uploads
  QA walk with Jeff, 2026-12-06: the built API (`develop` with T-031, plus this branch) and Vite on the `/tmp/astros-span-upgrade` copy, script `T-025 QA`; every save checked by the Rows query. Cases 35–37 pass:
  - 35: the rows after step 2 are exact; after the swap to CH 1 Relay, a drag (5–10 → 4–9 s) and the 12 s point set High survive the save and reload (all 104, the span with `channel: 0` and its position fields 0 / `null`). The upload answers 200 with no span-skip warning and no refusal. Back to QA gpio with a drag (→ 5–10 s) and the 2 s point set Low: all 301, as listed. No console error.
  - 36: the two lanes trade channels and each keeps its own events: case 35's lane all 104, the 20–25 s span `301|200|250|{"minGapMs":20,"maxGapMs":500}`.
  - 37: Right Pan → Channel 7 re-points the lane only; the span saves as `104|300|350|{"channel":7,"isServo":true,…}` with the servo defaults kept.
  - Not checked: body's ack. The modules weren't on serial (the API logged `Serial port closed` early in the session), so the deploy timed out after its 200, as expected (Jeff). Step 12's second upload, of the swapped-back GPIO script, wasn't run; GPIO span uploads were bench-acked in T-022.
