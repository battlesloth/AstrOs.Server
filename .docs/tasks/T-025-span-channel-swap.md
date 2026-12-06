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

## Task

- **`composables/useEventConverter.ts`:** convert spans per the Contract, and drop the blanket span throw for the GPIO ↔ digital pair.
- **Specs:** `useEventConverter.spec.ts`:
  - each direction keeps the times and gaps;
  - the payload fields;
  - a servo span still throws;
  - mixed lanes of points and spans.
- **QA:** `.docs/qa/random-span-events.md` gains a swap case.

## Acceptance criteria

- [ ] Both directions convert spans as pinned (spec), and a servo span still throws.
- [ ] Mutation: drop the gap copy, and the spec fails.
- [ ] By hand: swap a lane with a GPIO span to a Maestro digital channel and back, saving and uploading each time. There's no 400 and no span-skip warning.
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

Steps:

- [ ] RED: spec each direction (times, gaps, payload fields), a mixed lane each way, the round trip, both servo guards, GPIO points to a Maestro servo channel still converting, and a span on another pair still throwing; watch them fail
- [ ] GREEN: convert spans in `useEventConverter.ts`, guard the servo side, and keep the span throw for other pairs
- [ ] Mutation: drop the gap copy in each direction, and each servo guard; the spec fails each time
- [ ] QA: a swap case in `.docs/qa/random-span-events.md`, steps against the lanes configured in the QA DB
- [ ] Pre-commit: format + lint, `npm run build`, `npx vitest run`, per-commit review
- [ ] By hand on a dev-DB copy: swap a GPIO span lane to Maestro digital and back, saving and uploading each time (no 400, no span-skip warning)
- [ ] Pre-push review (`/pr-review-toolkit:review-pr`), then the QA walk with Jeff
