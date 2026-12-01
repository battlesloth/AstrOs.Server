# T-015: Edit a Maestro servo channel's release time

<!-- File: .docs/tasks/completed/T-015-release-time-field.md. Branch: feature/T-015-release-time-field. PR title: "T-015: Edit a Maestro servo channel's release time". -->

## Context

- **Spec:** `.docs/specs/20261122-0847-per-channel-servo-release-design.md` § The setting, § UI.
- **Project:** PLAN.md § Per-channel servo release time.
- **What exists before this task:** T-013 stores `releaseMs` per channel and round-trips it through the Vue model. T-014 sends it to the controllers. Until this task, it can only be changed by SQL.
- **Why the setting exists:** a linear actuator needs to stay powered longer than the 5 s default to finish its stroke.
- **Needs:** T-013. T-014 merged first (2026-12-01).

## Contract (pinned — do not change)

- **Storage:** `releaseMs` stays whole ms on the model. The UI shows and edits seconds with one decimal.
- **Conversion:** save `releaseMs = Math.round(seconds × 1000)`; display `releaseMs / 1000` with one decimal.
- **Range:** 1.0–120.0 s, step 0.1, from `astros_vue/src/constants/maestro.ts` (`RELEASE_MS_MIN` / `RELEASE_MS_MAX`, T-013). Default 5.0.
- **Servo channels only:** the field shows only when the channel is a servo (`isServo`). Switching a channel to digital hides it and **keeps** the stored value.
- **Out-of-range values:** a value outside the range is never written to the model. The form shows its existing error style; the API's 400 (T-013) is only the backstop.
- **The refused save (T-013's Contract, amended by Jeff 2026-11-27).** The 400 from `PUT /api/locations/` is `{ message: 'invalid_release_ms', problems: ReleaseMsProblemEntry[] }`. Each entry is `{ code, location, moduleIndex, boardIndex, channelIndex }`:
  - `code` is `RELEASE_MS_NOT_INTEGER` or `RELEASE_MS_OUT_OF_RANGE`;
  - the indexes are the channel's positions in the collection the page sent.
  - This task changes nothing in the API. The Vue side mirrors the `ReleaseMsProblem` enum (keep it in sync with the API's, as `constants/maestro.ts` does), finds each channel by its positions in the collection it sent, and shows one i18n message per code. Nothing from the request comes back to parse. (This replaces an `invalid` list pinned here on 2026-11-26.)
- **i18n:** keys under the servo settings' existing key group, one each for the label, the help text and the range error. The label is "Release after (s)"; the help text says the servo stays powered at least this long after each move, and slower moves stay on for their travel time. Final wording is the builder's.

## Task

- **The field:** add it to `components/modules/shared/AstrosServoSettings.vue`, which is used only by the Maestro channel (`AstrosMaestroChannel.vue`). Bind it through the same emit path as min, max and home.
- **Accessibility:** a `<label for>` matched to the input's `id`; the help text linked with `aria-describedby`; the range error with `role="alert"`.
- **Storybook:** update `AstrosServoSettings.stories.ts` with a default (5.0) story and an actuator (15.0) story.
- **Spec file:** `components/modules/shared/__tests__/AstrosServoSettings.spec.ts`.
- **From the T-013 reviews (2026-11-26):**
  - **The refused save.** `stores/location.ts` `saveLocationsToApi` keeps only the axios message, so a 400 `invalid_release_ms` shows as "Request failed with status code 400". Show an i18n message for each problem in the 400 (its code, and the channel found by its positions), not the axios message. A stored value outside the range (set by SQL before this task) loads into the model, and the page sends it back, so every save of every location answers 400 until it is fixed. That includes a digital or disabled channel, where the field is hidden. Give the operator a way out.
    - **Save is blocked while a release field shows an error (Jeff, 2026-12-01, from the pre-push review).** Saving past it kept the channel's old value while the field showed the new text, which reads as saved. Each field reports its error to the page (`composables/useInvalidFields.ts`), and Save refuses with an alert until none does.
    - **The way out (Jeff, 2026-12-01): fix it on load.** When the Modules page has loaded its locations, every Maestro channel whose stored `releaseMs` the server would refuse (not a whole number, or outside the range) is set to `RELEASE_MS_DEFAULT` (5.0 s) in the page. That covers servo, digital and disabled channels, and channels past the board's channel count. A warning toast names each channel, and the next save writes the value. Chosen over a "Reset to 5.0 s" button in the refusal, and over showing the field on hidden channels, which can't reach a channel past the channel count. The refusal message stays as the backstop.
  - **The components' local channel types.** `AstrosMaestroChannel.vue` (`MaestroChannel`) and `AstrosMaestroModule.vue` (`MaestroChannelType`, `MaestroBoard`, `MaestroModule`) declare their own interfaces without `releaseMs`. Replace them with `import type { … } from '@/models'`, not by adding the field to the copies. The server stores 5000 for a channel saved without the field, so a rebuild that drops it would reset a custom value with no error: today the type select spreads the channel and the other fields are edited in place.
  - **A component test that an edit keeps `releaseMs`:** e.g. switching a channel's type keeps `releaseMs: 15000`.
- **QA plan:** add the UI cases to `.docs/qa/maestro-channel-release.md` (created by T-013 with the API-level cases):
  - preconditions: T-013 + T-014, firmware with ESP T-010
  - cases:
    - the field shows on a servo channel and hides on a digital one
    - 15.0 saves, and after a sync the board releases ~15 s after a move (`Turning off servo` on the master console)
    - 0.9 and 120.1 are refused in the form
    - a digital → servo switch shows the kept value
    - a page reload shows the saved value

## Acceptance criteria

- [x] The spec covers:
  - hidden for `isServo: false`, shown for `true`
  - typing 7.5 emits `releaseMs: 7500`
  - typing 1.25 emits 1250
  - 0.9 and 120.1 emit nothing and show the error
  - loading `releaseMs: 15000` shows 15.0
- [x] Mutation check: drop the range guard and see the 0.9 test fail.
- [x] The Vue mirror of `ReleaseMsProblem` matches the API's (a spec reading the API source, as `constants/__tests__/maestro.spec.ts` does).
- [x] A refused save (`invalid_release_ms`) shows a message per code naming the channel found by its positions, and a stored out-of-range value on a channel whose field is hidden can still be fixed from the page (on load, set to 5.0 s with a warning naming the channel; Jeff, 2026-12-01).
- [x] The Maestro components use the model types, and a spec shows that editing a channel keeps its `releaseMs`.
- [x] Both stories render.
- [x] The QA plan's UI cases are added.
- [x] QA walk with Jeff (2026-12-01).

## Out of scope

- API validation and the refusal's shape (T-013).
- The wire format and the gate (T-014).
- Release settings for PCA9685 channels (non-goal).

## Verification

- `cd astros_vue && npx vitest run`; `npm run format && npm run lint`; `npm run build`.
- `npm run storybook`: both stories render.
- Bench with Jeff on the Modules page: set Right Pan to 15.0 and save, then sync and move it (a script move or the servo test; both arm the release). The master logs `Turning off servo 1 on module <n>` ~15 s after the move; a channel left at 5.0 still releases at ~5 s.

## Bench and QA results (2026-12-01, with Jeff)

Rig: master (body, 24-channel Maestro) and padawan Ashoka (core) on ESP `develop` `1.3.0-dev.177` (contains ESP T-010); API and Vue from this branch on a copy of the T-014 bench database, every `release_ms` reset to 5000 first; both ESP consoles logged with host timestamps (opening the USB-JTAG ports rebooted both boards once).

- **Changed during the walk (Jeff):** the help text became a tooltip and the field moved into the Min/Max/Home row (`cd09d602`). DaisyUI's tooltip was clipped by the channel list's scroll box inside the collapses, so it is the browser's own (`title`).
- **Case 13:** passed.
- **Case 14:** passed. Right Pan saved as 15000; the master's `DEPLOY_CONFIG` carried `1:1:1:1300:1830:1300:0:15000` with the other entries ending `:5000`, and it logged `release times: ch1 15000 ms; others 5000 ms`. Servo test, timed on the ESP uptime clock: Right Pan released 14.87 s after its last command, Right Tilt (5.0) 5.05 s. Right Pan's ~0.13 s shortfall is the firmware-side gap on ESP QA case 17.
- **Case 15:** passed (Jeff): both blocked saves showed the alert, and the error cleared while typing. A headless repro on the live page confirmed the blocked save sends no PUT, and that wheel scrolling over the focused field doesn't change it (Chromium).
- **Case 16:** passed; Channel 7 kept 15000 through the type switches.
- **Case 17:** passed; 1.25 stored 1250 and showed 1.3; tabbing through the field and saving left 1250.
- **Case 18:** passed; the label click focuses the field (Jeff, and headless); the field's accessible name is "Release after (s)" (spinbutton) and its description the help text.
- **Case 19:** passed; 999 (Output channel 0), 200000 (servo channel 6) and 1500.5 (channel 20, past a 12-channel count) gave three warnings naming each channel; after Save no refused value was stored.
- **Case 20:** passed; the refusal listed "Body Module, Maestro, channel 1 (Right Pan): must be from 1.0 to 120.0 s", every location kept `qa-marker`, and the API logged `saveLocations: refused: body uartModules[0].boards[0].channels[1] RELEASE_MS_OUT_OF_RANGE`; with the API stopped the next save showed its error alone; after a restart a reload showed no warning.

## Implementation checklist

Builder's choices (2026-12-01): this form has no error style yet, so the range error uses DaisyUI's `input-error` and a line of text with `role="alert"`. The range is judged on the rounded ms, the value the server checks, so 0.9996 s saves as 1000. The value is committed on `change` or blur (both come before a click on Save), so neither out-of-range text nor an in-range prefix typed on the way to it ("120" on the way to "120.1") reaches the model; the error shows on commit and clears as soon as the text is valid (pre-commit review). Only edited text is committed, since the shown text has one decimal and re-reading an unedited "1.3" would round a stored 1250 to 1300 (pre-push review). A refusal entry the page can't fully name (an unknown code or position) asks for a reload instead of a fix, and the load fix is skipped when the locations failed to load (the store may hold stale data). The field's ids come from `useId()`, since two Maestros in one location give their channels the same testId. During the QA walk (Jeff, 2026-12-01) the field moved into the Min/Max/Home row, with its error stacked under it, and the help text became a tooltip: the browser's own (`title`), since the channel list's scroll box inside collapsing panels clips DaisyUI's CSS tooltip (Jeff's call); the sr-only copy keeps `aria-describedby`. The refusal's problems are listed in the existing save-error alert, which gains an optional list. The load fix runs in the Modules page's `onLocationsLoaded`, not the store, because the scripter loads locations through the same store and never saves them.

- [x] RED → GREEN: `enums/releaseMsProblem.ts` mirrors the API's `ReleaseMsProblem` (`enums/__tests__/releaseMsProblem.spec.ts` reads the API source)
- [x] RED → GREEN: pure helpers in `utils/maestroReleaseMs.ts`: `releaseMsProblem`, seconds text ↔ ms, `resetInvalidReleaseMs` (every channel, including past the channel count), and resolving a refusal's positions to a channel
- [x] RED → GREEN: the field in `AstrosServoSettings.vue` (`__tests__/AstrosServoSettings.spec.ts`): hidden or shown with `isServo`, 7.5 → 7500, 1.25 → 1250, 0.9 and 120.1 emit nothing and show the error, 15000 shows 15.0. Mutation: drop the range guard
- [x] RED → GREEN: the Maestro components use the model types; switching a channel's type keeps `releaseMs: 15000`
- [x] RED → GREEN: the refused save: the store returns the problems resolved to channels; the Modules page lists one message per problem; other failures keep the axios error message
- [x] RED → GREEN: the load fix in `ModulesView`: a refused value becomes 5000, with one warning per channel
- [x] i18n keys; stories (default 5.0, actuator 15.0)
- [x] QA plan `.docs/qa/maestro-channel-release.md`: preconditions and the UI cases, plus the load fix (cases 13–20)
- [x] Pre-commit: vue gates (format, lint, build, tests); code review (2026-12-01). Fixed: an out-of-range edit wrote its in-range prefixes to the model (now committed on `change`/`blur`); duplicate ids with two Maestros in a location (`useId`); invalid text surviving a type switch; a refusal with no readable entries showing an empty list; an exhaustive code-to-message map; a spec and story for the alert's list; QA cases 15, 16 and 20. Each code fix mutation-checked (the exhaustive map by the build). The rest went to the PLAN.md Backlog
- [x] Pre-push `/pr-review-toolkit:review-pr` (2026-12-01, five agents). Fixed: an unedited field rewrote a stored value off the 100 ms grid on blur (1250 → 1300; three agents); Save blocked while a release field shows an error (Jeff); the load fix skipped after a failed load; unknown codes and unnamed positions ask for a reload, with a console warning; the refusal's message and entry fields pinned against the API source; board walks guarded; the save sends a copy, so edits during the request can't move positions; `aria-errormessage` dropped (announced three times); tests for core/dome mapping, array index vs `channelNumber`, every board, the save after the load fix, rounding and the error staying while the text is invalid. Each code fix mutation-checked. The rest went to the PLAN.md Backlog
- [x] Storybook check (2026-12-01, headless Chromium, re-run after the pre-push fixes and again after the QA layout change): Default shows 5.0 and Actuator 15.0; typing 150 and pressing Tab shows the range error directly under the field, at 900 and 560 px; the alert's `WithDetails` story lists both lines; no console errors
- [x] Bench and QA walk with Jeff: `maestro-channel-release.md` cases 13–20 (2026-12-01, all passed; see results)
- [x] PLAN.md close-out at merge (PR #144, merged 2026-12-01)
