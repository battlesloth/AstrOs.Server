# T-043: Say "up to date" on the Firmware page only when a board is on the target

<!-- File: .docs/tasks/T-043-firmware-rows-up-to-date.md. Branch: feature/T-043-firmware-rows-up-to-date.
     PR title: "T-043: Say \"up to date\" on the Firmware page only when a board is on the target". -->

## Context

Found by the 1.3.0-RC.1 release regression on 2026-12-14 (issue 9 in the local `.data/regression-1.3.0-RC.1/ISSUES.md`; bench screenshots `pw/shots/fw-targets-*` there). Jeff, the same day: option A, fix for RC.2, without a new "below minimum" pill.

The Firmware page's controller rows (`AstrosFirmwareControllerRow` → `AstrosFirmwareVersionDelta`, and `selectModePillKind`) misreport "up to date" in three ways:

1. **A board on the target shows an update arrow.**
   - With the fleet on RC.1 and the target `v1.3.0-RC.1`, each row reads `1.3.0-RC.1 → v1.3.0-RC.1`, with no "Up to date" pill.
   - Release tags carry a `v` and boards report without one. Both `AstrosFirmwareVersionDelta`'s `upToDate` and `selectModePillKind` compare with a raw `target === current`.
2. **With no target, every row says "up to date".**
   - `upToDate` is `target === null || target === current`.
   - The page opens with no release selected (`selectedReleaseTag` starts `null`), so a board on **1.2.2**, below the 1.3.0 minimum, reads `1.2.2 · up to date`.
3. **A board with no known version says "up to date" too.** The store's placeholder `—` (`stores/firmware.ts`, the `controllers` computed) reads `— · up to date` when no target is picked.

**Why it matters for this release:** 1.3.0 requires every 1.2.x board to update, and this page is where operators do it. Its first view contradicts the Modules page and the sync toasts, which say "update its firmware first". This is pre-existing since d.4, not an RC regression.

## Contract (pinned — do not change)

- **The props** of `AstrosFirmwareVersionDelta` (`current: string`, `target: string | null`) and its call sites (the controller row and the confirm modal).
- **`selectModePillKind`'s signature and pill priority:** offline > downgrade > upToDate > none.
- **`compareTags` in `utils/version.ts`.** It already accepts an optional `v` prefix and returns `NaN` for malformed input. This task only calls it.
- **The firmware store's `target` and `controllers` computeds,** including the `—` placeholder and `'local-build'` as the upload-mode target.
- **The i18n keys** `firmware_view.controllers.up_to_date_suffix` and `…pill.up_to_date`, and their text. No new copy.
- **The downgrade detection and its styling.**

## Task

1. **One equality helper.** "On target" means `compareTags(current, target) === 0`. Use it in `AstrosFirmwareVersionDelta`'s `upToDate` and in `selectModePillKind`, replacing both string compares. With `NaN` (a `—` current, a malformed version, or `'local-build'`), the board is not on the target. A small exported helper next to `compareTags` (for example, `isSameVersion`) keeps the two sites in step.
2. **No target, no claim.** When `target` is `null`, `AstrosFirmwareVersionDelta` shows the current version alone: no "· up to date" suffix and no arrow. The same goes for a `—` current with no target.
3. **Specs.**
   - **`AstrosFirmwareVersionDelta.spec.ts`:** the existing case "renders the up-to-date suffix when target is null" pins today's behaviour, and this task deliberately inverts it. Add the `v`-prefix case (`1.3.0-RC.1` vs `v1.3.0-RC.1` → suffix, no arrow) and the `—` cases.
   - **`selectModePillKind.spec.ts`:** a `v`-prefixed target equal to current → `upToDate`.
   - **The confirm modal:** a `v`-prefixed target equal to current renders no arrow.
4. **QA plan.** In `.docs/qa/firmware-ota-flash-ui.md`:
   - Case 1 (cold load): rows show their current versions with no "up to date" text until a release is picked.
   - New case: pick the release the fleet is already on. Each online row reads "· up to date" with the "Up to date" pill, and no arrow.

## Acceptance criteria

- [ ] With the fleet on `1.3.0-RC.1` and the target `v1.3.0-RC.1`, every online row reads `1.3.0-RC.1 · up to date` with the "Up to date" pill, and no arrow.
- [ ] With no release picked, no row says "up to date", including a 1.2.2 board and an unknown (`—`) board.
- [ ] Upgrade and downgrade rows render as before, including `— → v1.3.0` for an unknown board with a target, and the `local-build` target in Upload mode.
- [ ] The confirm modal's per-controller lines follow the same rule.
- [ ] Mutation: put back the raw `===` in either site and confirm its spec fails.
- [ ] `firmware-ota-flash-ui.md` has the updated case 1 and the new case.
- [ ] Bench, human-gated at the RC.2 regression: see Verification.

## Out of scope

- **A "below minimum" or "update required" pill** for a controller reporting `firmwareCompatible: false` (Jeff, 2026-12-14: left out). It's new copy and a new pill kind.
- **Preselecting a release** when the page opens.
- **The other firmware-page notes:** the release size shown is the first asset's, not the fleet variant's, and other details (regression issue 13). They have their own decision.

**Quick fix riding on this branch** (regression issue 10; Jeff, 2026-12-14). It's a separate quick-tier commit, not part of this task's diff review:
- In `astros_vue/src/locales/enUS.json`, fix "Humnan Cyborg Relations" → "Human Cyborg Relations" in all three `hcr` keys.
- Reword `firmware_view.controllers.status_dot_aria`, `"{label} is {status}"`, which reads "Body is needs sync", to `"{label}: {status}"`.
- Also a quick fix (regression issue 23, new in 1.3.0 from T-038; Jeff, 2026-12-14): in `AstrosScriptRow.vue`, the disabled Run button's `.tooltip` wrapper (`data-testid="script-run-tooltip"`) gets `tooltip-left`. Its hidden 320 px bubble, centred above a button near the row's right edge, widens the Scripts list at 1024–1060 px (scrollWidth 1038 vs clientWidth 1009) and fails Scripts-page QA case 11.
  - Verify with the headless layout probe at 1024 px with a needs-repair script: scrollWidth equals clientWidth. Then rerun case 11.
  - If `tooltip-left` doesn't settle it, stop and raise it rather than clipping the list's overflow.

## Verification

- `cd astros_vue && npm run test:unit -- --run src/components/firmware` green, then the full `npm run test:unit -- --run` and `npm run build`.
- The mutations from the acceptance list, each failing a spec.
- Bench, at the RC.2 regression, on `/firmware`:
  1. Open the page cold. Rows show bare versions and no "up to date".
  2. Pick the release the fleet runs. Every online row is "up to date".
  3. Pick an older release. The rows show downgrades.
  4. With a board on 1.2.2 (the T-040 bench), pick the current release. That row shows `1.2.2 → v1.3.0…`.

## Implementation checklist

<!-- Added when work starts. -->
