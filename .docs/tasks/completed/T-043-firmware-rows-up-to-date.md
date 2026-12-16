# T-043: Say "up to date" on the Firmware page only when a board is on the target

<!-- File: .docs/tasks/completed/T-043-firmware-rows-up-to-date.md (completed 2026-12-15; PR #170). Branch: feature/T-043-firmware-rows-up-to-date.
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

Test-first (`astros_vue/`):

- [x] `isSameVersion(a, b)` in `utils/version.ts`, next to `compareTags`: true only when `compareTags(a, b) === 0`, so `NaN` (a `—`, `local-build`, a malformed version) is never the same, even for matching strings. Specs in `utils/__tests__/version.spec.ts`: equal with or without a `v`, different versions (`1.3.0` vs `v1.3.0-RC.1` included), and the `NaN` cases.
  - RED: the three specs failed with `isSameVersion is not a function`.
- [x] `selectModePillKind` takes `upToDate` from `isSameVersion`; the priority (offline > downgrade > upToDate > none) is unchanged. Specs: a `v`-prefixed target equal to current → `upToDate`; `—` with or without a target → `null`; `local-build` against itself → `null`.
  - RED: `expected null to be 'upToDate'` (the `v` prefix) and `expected 'upToDate' to be null` (`local-build`). The `—` spec passed before the change: a guard, not a RED.
- [x] `AstrosFirmwareVersionDelta`: `upToDate` is `target !== null && isSameVersion(current, target)`, and the arrow branch is `v-else-if="target !== null"`, so a `null` target shows the current version alone. Specs: "renders the up-to-date suffix when target is null" inverted (now `1.2.2` alone: no suffix, no arrow); `—` with no target alone; the `v`-prefix case (suffix, no arrow, no target); `— → v1.3.0`; `1.3.0-RC.1 → local-build`, with no suffix or downgrade.
  - RED: `expected '1.2.2· up to date' to be '1.2.2'`, `expected '—· up to date' to be '—'`, and the `v`-prefix case's suffix missing (`expected false to be true`; the row rendered `1.3.0-RC.1→v1.3.0-RC.1`). The `— → v1.3.0` and `local-build` specs passed before the change: guards for "renders as before".
- [x] Confirm modal spec (`AstrosFirmwareConfirmModal.spec.ts`, new describe that mounts the real delta; the ack-region specs keep their stub): a `v`-prefixed target equal to current renders `· up to date` and no arrow; a board below the target renders the arrow.
  - RED, run against the original `AstrosFirmwareVersionDelta.vue` from `HEAD` (the delta was already fixed): `expected 'Body1.3.0-RC.1→v1.3.0-RC.1' to contain 'up to date'`. The fixed file was restored byte-identical (`cmp`).
- [x] Mutations, each over `src/components/firmware` and `version.spec.ts` (85 specs), each file restored and checked byte-identical (`cmp` and an unchanged `git diff` hash):

  | Mutation | Specs that failed |
  | --- | --- |
  | `selectModePillKind`: `target === controller.current` back | 2: the `v`-prefix and `local-build` specs |
  | Delta: `props.target === props.current` back (null-target change kept) | 2: the delta's `v`-prefix spec and the modal's |
  | Delta: `target === null \|\| isSameVersion(…)` (null target up to date again) | 2: the delta's two null-target specs |
  | Delta: `v-else-if` back to `v-else` | 2: the delta's two null-target specs |
  | `isSameVersion`: strip-`v` string compare instead of `compareTags` | 2: the helper's `NaN` spec and the pill's `local-build` spec |

QA and checks:

- [x] `firmware-ota-flash-ui.md`: case 1 rewritten as numbered steps with **Pass:** / **Fail:** lines (bare versions; no "up to date", arrow or "Up to date" pill until a release is picked), and new case 13 (pick `v1.3.0-RC.1`: Body and Core `1.3.0-RC.1 · up to date` with the pill and no arrow, Dome `— → v1.3.0-RC.1` offline, and the confirm modal's Core line), against the bench: Body the master (`00:00:00:00:00:00`), Core the padawan "Ashoka", no controller on Dome, the fleet on `1.3.0-RC.1`. The plan's other cases keep their **Steps:** / **Expected:** form.
- [x] Checks, after the last code edit (`astros_vue/`): `npm run format` and `npm run lint` exit 0 with no changes; `npx prettier --check --experimental-cli "src/**"`: "All matched files use Prettier code style!". `npm run test:unit -- --run src/components/firmware`: 9 files, 69 pass; the util spec: 16 pass; the full run: 100 files, 2,179 pass, 1 todo. `npm run build` (vue-tsc + vite): exit 0. The API is untouched.
- [x] Per-commit review (2026-12-14). Nothing Critical or Important. Fixed:
  - QA cases 1 and 13 name versions by role ("the release the fleet runs", "`<the fleet's version> · up to date`"), with RC.1 as the example, so they hold at RC.2.
  - The plan's Preconditions named a Dome padawan. They now name today's bench (Body the master, Core the padawan "Ashoka", both synced and on the same release, no controller on Dome), which cases 1, 13 and 14 are written against.
  - The modal spec asserts the current-version span (`1.3.0-RC.1`, not the target's `v1.3.0-RC.1`), and the upgrade line's current (`1.2.2`) and target (`v1.3.0-RC.1`) spans. Mutation, modal spec only: the delta rendering the target in its current slot fails both specs (`expected 'v1.3.0-RC.1' to be '1.3.0-RC.1'`, `… to be '1.2.2'`); rendering the current in its target slot fails the upgrade spec (`expected '1.2.2' to be 'v1.3.0-RC.1'`). Each restored byte-identical.
  - New QA case 14 (Verification's bench step 4): Core rolled back to 1.2.2 over OTA (the T-040 setup), bare `1.2.2` with no release picked, `1.2.2 → <the picked release>` with no "up to date" or pill once one is, then Core restored.
  - Stories: the delta's `UpToDate` and the row's `SelectModeUpToDate` use a bare current (`1.4.2`, `1.4.0`) against a `v` target, as boards report.
  - Comments: the `utils/version.ts` header names the up-to-date check; the delta's comment says "the delta" (it also renders in the confirm modal). `selectModePillKind`'s second parse stays, as the task puts the helper at both sites.
  - PLAN.md Backlog group "From the T-043 review (2026-12-14)": the dev-vs-RC pre-release order (`compareTags('1.3.0-dev.4', 'v1.3.0-RC.1')` is `1`), in `15cbf7ef`.
  - Checks rerun after the last code edit: format and lint exit 0, prettier check clean; firmware specs 69 pass, util spec 16, full run 2,179 pass and 1 todo; `npm run build` exit 0.
- [x] Pre-push review (2026-12-14), at `74b52326` (the task, the quick-fix commit `96591dfe`, and `origin/develop` merged). Nothing Critical. Fixed:
  - `FirmwareControllerView.current`'s doc (`types/firmware.ts`) said a board reports `'v1.4.0'`. It now says: the version without a `v`, or `'—'` when unknown, which never parses; compare with `isSameVersion` or `compareTags`, never `===`.
  - Row rendering specs (`AstrosFirmwareControllerRow.spec.ts`, real enUS): a board on the `v`-prefixed target (suffix, no arrow, `Up to date`, enabled); no target (`1.2.2` alone, empty right column); `local-build` (target span, no pill, enabled); a bare-version downgrade (`is-downgrade`, `Downgrade` pill, disabled); progress mode `done` on the target (suffix, right column exactly `Done`, no checkbox). The status dot's `aria-label` per status: `Body: online`, `Body: offline`, `Body: needs sync`.
  - The confirm modal's mixed lines (on the target, an upgrade, a downgrade); the delta's `local-build` spec checks the current span and no `is-downgrade`; the pill's real upload cases (`1.3.0-RC.1` and `9.9.9` against `local-build`); `AstrosScriptRow`'s no-repair case has no `tooltip-left`; the store projects an unreported version as `'—'`, which `isSameVersion` never matches.
  - QA plan: case 14 step 1 opens with `firmware-version-gating.md` case 15 step 1's precaution (Stop All, Clear Panic; no script run, which messages every controller, and no Test or servo test on Core until step 9, as a queued run on 1.2.2 drives Core's Maestro channels to 500 µs and holds them). The release dropdown is named by place (its "Select release" label is screen-reader only). Case 1 waits for the releases and green dots. Case 2 says a progress row reads `· up to date` once its controller is on the release.
  - Comments: the `version.ts` header names the downgrade guard's users and the up-to-date check, not the release picker (that uses GitHub's `prerelease` flag); `selectModePillKind`'s JSDoc lists every null case; the delta's NaN comment; one line each at the store's `'—'` placeholder and `'local-build'` sentinel (comments only; the Contract pins the computeds' behaviour, not their comments).
  - Stories: the board fixtures drop the `v` (the delta's `NoTarget`, `Upgrade` and `Downgrade`; the row, panel and modal fixtures), each story still showing what its name says. Spec fixtures keep theirs.
  - Backlog (PLAN.md, "From the T-043 review"): the dev-vs-RC entry extended (semver §11.4.2's ASCII order, treat same-core dev and RC as unknown, `version_gen.py` and a dirty tree); a below-minimum board reading `Up to date`; a stale `Up to date` after the WebSocket drops; no downgrade check in upload mode; a non-semver tag disabling the guard; a same-version re-flash confirmed early; one `isNewerVersion` helper for the four downgrade sites.
  - Mutations, each over the firmware, script-row, store and util specs (252), each file restored byte-identical (`cmp` and an unchanged `git diff` hash):

    | Mutation | Specs that failed |
    | --- | --- |
    | Row: pill `v-if="pillKind && pillKind !== 'upToDate'"` | 1: the `v`-prefix row spec |
    | Row: `:target="null"` to the delta | 4: the row specs with a target |
    | Row: the select-mode pill's `v-if` set to `true` | 1: the progress-mode spec |
    | Row: `'needs_synced'` key mapping changed | 1: `Body: needs sync` |
    | enUS: `"{label} is {status}"` back | 3: all three status-dot specs |
    | Modal: `:current="selectedControllers[0]!.current"` | 1: the mixed-lines spec |
    | Delta: the target in the current slot | 8, the `local-build` spec among them |
    | Delta: NaN counted as a downgrade | 3, the `local-build` spec among them |
    | Pill: NaN counted as a downgrade (`!(cmp <= 0)`) | 5, the new upload spec among them |
    | Script row: `'tooltip-left': true` | 1: the no-repair spec |
    | Store: placeholder `'0.0.0'` | 1: the placeholder spec |

  - Checks after the last code edit: format (rewrapped the new row spec) and lint exit 0, prettier check clean; full run 100 files, 2,190 pass, 1 todo; `npm run build` exit 0.
- [x] Per-commit review of the fix pass (2026-12-14). Nothing Critical; fixed:
  - Important: `selectModePillKind`'s JSDoc missed a null case. It now says the list holds for a board that isn't offline, and that null covers either version not parsing (`—`, a malformed version or release tag, `local-build`).
  - The confirm modal's `downgradeControllers` comment said NaN "safely falls through (`NaN > 0` is false)" beside an explicit `!Number.isNaN` guard; reworded as the delta's was.
  - The `v`-prefix and `local-build` row specs now check the current-version span. The mutation `:current="target ?? controller.current"` (the row shows `v1.3.0-RC.1 · up to date`) failed only the downgrade spec before; it fails 3 now. The row was restored byte-identical.
  - QA: case 2's re-flash row reads `· up to date` beside Updating or Queued; case 14's precaution forbids any script run, since a run messages every controller.
  - `PLAN.md`: the upload-mode entry cites `stores/firmware.ts:164`, where the `'local-build'` target is.
  - Left as is: the store placeholder spec's `isSameVersion` line tests the util, not the store; the `toBe('—')` beside it catches the mutation.
- [x] QA walk with Jeff (2026-12-14 to 2026-12-15): `firmware-ota-flash-ui.md` cases 1, 13 and 14 and `scripts-page.md` case 11, all pass.
  - **Setup:**
    - The container `astros-t043`: the RC.1 image (`astros-server-dev:1.3.0-dev.1`) with this branch's Vue build (`astros_vue/dist` at `0ae066f7`) mounted over nginx's html.
    - A fresh copy of the RC.1 bench data; ports on 127.0.0.1; `--device /dev/ttyUSB0:/dev/ttyS0 --group-add keep-groups`.
    - Both boards started on 1.3.0-RC.1.
  - **Case 14's two flashes of Core (Ashoka) went through the server:**
    - Down to v1.2.2, with Allow downgrades and the ack. The padawan console showed `handleBegin accepted … totalSize=1275072` on `ota_1`, all 9,962 chunks acked with no NAKs, `1275072 bytes verified`, `App version: 1.2.2` and `OTA rollback cancelled`. The API then reported Core on `1.2.2` with `firmwareCompatible:false`.
    - Back to v1.3.0-RC.1: `totalSize=1293088` on `ota_0`, `1293088 bytes verified`, `App version: 1.3.0-RC.1` and rollback cancelled. The orchestrator logged `VERSION_CONFIRMED … 1.3.0-RC.1`, and Core reported up, synced and compatible. Step 9 was checked after the restore.
  - **Case 11:** from 1024 px to about 1060 px, with three scripts that need repair in the list (`T-004 QA`, `RC VS 11 timing`, `RC VS 8 table full`), there is no horizontal scrollbar. Their disabled Run's tooltip opens to the left, shown in full.
  - **Found on the way:** a half-screen laptop window switches the app to `/mobile`. That became T-045 for RC.2 (Jeff, 2026-12-15).
- [ ] Bench, at the RC.2 regression (Verification).
