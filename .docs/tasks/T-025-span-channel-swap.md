# T-025: Convert random spans when swapping GPIO and Maestro digital channels

<!-- File: .docs/tasks/T-025-span-channel-swap.md. Branch: feature/T-025-span-channel-swap. PR title: "T-025: Convert random spans on channel swap". -->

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

- [ ] Both directions convert spans as pinned (spec), and a servo span still throws.
- [ ] Both directions convert in place (spec): the same objects come back, and a throw changes nothing.
- [ ] Mutation: drop the gap copy, and the spec fails.
- [ ] By hand: swap a lane with a GPIO span to a Maestro digital channel and back, saving and uploading each time. There's no 400 and no span-skip warning.
- [ ] By hand: after a swap, drag a span and edit a point on the swapped lane, save and reload. Both changes stay.
- [ ] The QA case is added.

## Out of scope

- Servo span conversion (not in the spec).
- Any change to the swap dialog.

## Verification

- `cd astros_vue && npx vitest run`; `npm run format && npm run lint`; `npm run build`.
- The by-hand swap above, on a dev DB copy.

## Implementation checklist

Notes (2026-12-05, at start):

- The swap dialog only pairs channels of the same `ScriptChannelType` (`swapChannels` looks both resources up with one `chType`). So the reachable conversions are ESP GPIO ↔ Maestro digital (both `GPIO` lanes) and Maestro servo ↔ another servo sub-type. A Maestro servo lane never reaches a GPIO target through the dialog. The converter still guards it, per the Contract.
- `convertEventsForChannelType` keeps its signature: it gets the source sub-type and the target channel. It spots a Maestro servo span in two ways:
  - GPIO → Maestro: the target `MaestroChannel.isServo` is true and the lane holds a span. It throws, and points keep converting as today.
  - Maestro → GPIO: a span whose payload says `isServo: true`. It throws. The payload's copy is the only servo signal the converter has, and the scripter doesn't open a script whose channel switched servo↔digital (1.4.0 repair wizard).
- Every other pair keeps today's order: a lane with a span throws the span error, and a lane of points throws "not supported".
- Found while building (traced in code; Jeff chose convert in place, 2026-12-05): the timeline gets the store's event objects (`ScripterView.vue`, `Object.values(sc.events)`), a drag writes `box.scriptEvent.time` (`useEventBoxes.ts`), and Edit only redraws, so both rely on sharing those objects. The swap assigned the converter's new objects (`scripter.ts` `updateChannelValues`), and the timeline only renamed the lane, so its boxes kept the old objects. Contract amended: convert in place.

Steps:

- [ ] RED: spec each direction (times, gaps, payload fields), a mixed lane each way, the round trip, both servo guards, GPIO points to a Maestro servo channel still converting, and a span on another pair still throwing; watch them fail
- [ ] GREEN: convert spans in `useEventConverter.ts`, guard the servo side, and keep the span throw for other pairs
- [ ] RED → GREEN: convert in place (Contract, amended 2026-12-05): the same map and objects come back, and a throw leaves them untouched
- [ ] Mutation: drop the gap copy in each direction, and each servo guard; the spec fails each time
- [ ] QA: a swap case in `.docs/qa/random-span-events.md`, steps against the lanes configured in the QA DB
- [ ] Pre-commit: format + lint, `npm run build`, `npx vitest run`, per-commit review
- [ ] By hand on a dev-DB copy: swap a GPIO span lane to Maestro digital and back, saving and uploading each time (no 400, no span-skip warning); after a swap, drag a span and edit a point on the swapped lane, save, reload: both changes stay
- [ ] Pre-push review (`/pr-review-toolkit:review-pr`), then the QA walk with Jeff
