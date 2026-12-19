# T-046: Show the master's Download and Transfer stages when only padawans are flashed

<!-- File: .docs/tasks/completed/T-046-relay-stages.md. Branch: feature/T-046-relay-stages.
     PR title: "T-046: Show the master's Download and Transfer stages when only padawans are flashed". -->

## Context

Reported by Jeff, 2026-12-18: when the Firmware page flashes modules without Body, Body's Download and Transfer stages are greyed out, so the page looks like it's doing nothing.

Every padawan update goes through the master. The server uploads the file to it over serial (about 2.5 minutes on the bench, `firmware-ota-phase-c-server.md` S1), and the master then sends it to each padawan. The STAGES board only gives a controller live rows when it is a target of the job:

- **Body** isn't a target, so `controllerStageColumn` gets no state for it: the column is dimmed, reads "NOT IN UPDATE" and every row is pending.
- **Core** carries the upload (`UPLOADING_TO_MASTER`, with byte counts, which the server copies onto every target), but a padawan's Download row is always "Master only" (`na`).

Reproduced against the real store with a Core-only job: while the state is `UPLOADING_TO_MASTER` at 50%, no row in any column is current. The progress reaches the page and nothing shows it. An upload that fails partway has the same gap: no row shows the `!`.

## Contract (pinned — do not change)

- **The WS messages and the API.** The data needed is already in the padawans' states. No `astros_api` or AstrOs.ESP change.
- **The store's `controllerStates`.** Body gets no invented entry: it isn't a target, and the panel, the result bar and `failedControllers` all read that map.
- **Columns of controllers that are in the job,** master or padawan, and of a padawan that isn't ("NOT IN UPDATE", dimmed).
- **`stageRowState`** and `FIRMWARE_STAGES`.

## Task

1. **Relay column** (`utils/firmwareStageBoard.ts`). When the master isn't a target but at least one padawan is, its column follows the padawan that is furthest behind:
   - New `StageColumnRole` `'relay'`: not dimmed, role line "MASTER · RELAY ONLY".
   - Download: current with the upload's live percent, then done (100%).
   - Transfer: current until every padawan has the file, then done. No percent, as for a master in the job.
   - Verify, Flash and Reboot: `na` (the `—` glyph), hint "Not being flashed".
   - A FAILED padawan is skipped while another is still going or finished: its own column shows the failure. When every padawan FAILED, the failed stage shows on the relay's row if it is Download or Transfer.
2. **Store** (`stores/firmware.ts`). `stageBoard` uses the relay column for the master in that case.
3. **Column component.** The label for the new role, and stories for the relay column and for a board flashing Core only.
4. **i18n.** `firmware_view.stages.relay_only` and `firmware_view.stages.not_flashed`.
5. **QA plan.** A Core-only case in `.docs/qa/firmware-ota-flash-ui.md`.

## Acceptance criteria

- [x] Core-only job: while uploading, Body's Download row is current and shows the upload's percent.
- [x] While Core receives, Body's Download is done and its Transfer is current; once Core is past receiving, both are done and stay done to the end of the job.
- [x] With Core and Dome in the job, Body's Transfer stays current until both are past receiving.
- [x] Body's Verify, Flash and Reboot never become current, done or failed in a job it isn't in.
- [x] An upload that fails after it has started puts the `!` on Body's Download row. (Before that, no stage is known and no row is marked, as for a master in the job: Backlog.)
- [x] Body in the job, and the board before any job, render as before.
- [x] Mutations, each failing a spec: the furthest-behind choice, the FAILED skip, the `na` rows, and the store's relay branch.
- [ ] Human-gated: the new QA case on the bench. (Open at close-out, 2026-12-18: passed on a mock bench only; the real-bench run is under Next in `PLAN.md`.)

## Out of scope

- The topology card: Body's node keeps its "not selected" outline while it relays. Its lines already animate.
- The controllers panel's pills, and the page's copy outside the STAGES board.
- `failedStage` being the job's stage rather than each controller's own (documented on `ControllerStageColumnOptions`).

## Verification

- `cd astros_vue && npm run test:unit -- --run src/utils src/stores src/components/firmware` green, then the full `npm run test:unit -- --run` and `npm run build`.
- The mutations in the acceptance list.
- Bench: the new QA case (flash Core only, watch Body's column).

## Implementation checklist

- [x] Reproduce with the real store (Core-only job: no current row in any column during the upload)
- [x] Failing specs: util, store, column component
- [x] `relayStageColumn`, the store's relay branch, the role label, i18n, stories
- [x] QA case 15
- [x] Mutations (the four listed, plus the live-stage fallback, the empty-job guard, the master-only check and the all-padawans input)
- [x] Per-commit review: nothing Critical or Important; Minors fixed, older causes to the Backlog
- [x] Five-agent pre-push review: nothing Critical; three Important test gaps and the comment, QA and Backlog wording fixed
- [x] QA case 15 on a mock bench (Jeff, 2026-12-18: passed): the real API and this branch's Vue app over a PTY pair, with a simulated master and padawan
- [ ] QA case 15 on the real bench (open at close-out; under Next in `PLAN.md`)
