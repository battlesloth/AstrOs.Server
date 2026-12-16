# Cockpit manual QA

Tests for the smoke-test cockpit's UI behavior. Run before merging cockpit changes.

## Preconditions

- Smoke-test cockpit running: `cd astros_smoke_test && npm run web:dev`
- Browser at `http://localhost:5174`
- Every controller runs AstrOs.ESP 1.3.0+ with ESP T-010 (PR #66): scenarios that call `deployConfig` send 8-field Maestro entries straight to the port, past the server's firmware gate, and 1.2.x overwrites its SD Maestro config with entries it can't parse.
- AstrOs.Server stopped (so the serial port is free if connection is exercised; cases 3–6 need the cockpit connected to the bench, regression 1.3.0-RC.1)
- Optional: `SMOKE_LOG=server` for server-side debug output

## Scenario severity rendering

1. **Badge colors and presence**
   - `format-and-sync`, `full-happy-path` → red `destructive` badge, name in orange
   - `panic-drill`, `servo-test-sweep` → yellow `caution` badge, name in amber
   - `config-only`, `sync-only`, `direct-command-sweep` → no badge, name in the same color as other unbadged controls

2. **Caution name color sanity check**
   - The destructive rule intentionally uses different shades for name and badge (warmer name vs. red badge) for contrast.
   - The caution rule uses the same amber for both name and badge.
   - **Pass:** the caution row's name reads clearly against the dark background and the matching name+badge does not look washed out.
   - **If fail:** file a follow-up to give caution its own slightly different name shade, matching the destructive asymmetry. Current values live in `astros_smoke_test/src/web/ui/components/ScenarioList.vue` (search for `.badge-caution` and `.scenario.caution`).

3. **Click behavior — safe scenarios**
   - Click `config-only`. The scenario fires immediately. No modal appears.
   - (Connect first: while disconnected every scenario button is disabled, with the hint "Connect to a serial port to enable scenarios.", so the UI can't reach the "Not connected" 409; regression 1.3.0-RC.1.)

4. **Click behavior — caution scenarios**
   - Click `servo-test-sweep`. The scenario fires immediately. No modal appears.
   - Same for `panic-drill`.
   - The yellow badge is the visual signal; no extra confirmation step.

5. **Click behavior — destructive scenarios**
   - Click `format-and-sync`. The destructive-confirmation modal appears with the scenario id and description.
   - Click Cancel. The modal dismisses; no run is attempted.
   - Click `format-and-sync` again, then Confirm. The run starts, and it really wipes the SD card on every controller, stored scripts included: confirm only where that's acceptable (regression 1.3.0-RC.1).

6. **Direct API check**
   - With cockpit running, in a terminal:
     ```bash
     curl -X POST http://localhost:5174/api/run/format-and-sync -H 'Content-Type: application/json' -d '{}'
     ```
     Expected, with the cockpit connected: HTTP 409 with body containing `"is destructive"`. (Disconnected, the "Not connected" 409 is checked first; regression 1.3.0-RC.1.)
   - Same endpoint with `-d '{"confirm":true}'`: expected to either succeed (returning a `runId`) if connected, or 409 "Not connected" if not. Either way, the destructive guard does not refuse. (Connected, this runs case 5's SD wipe.)
   - `curl -X POST http://localhost:5174/api/run/servo-test-sweep -d '{}'`: expected to either succeed or return "Not connected" — never the destructive 409.

## CLI severity behavior

The smoke-test CLI (`npm run smoke list`, `npm run smoke scenario <id>`) was updated in the same Phase A migration. The behavior changes mirror the cockpit:

1. **`npm run smoke list` output** — the plain-text listing now shows `[caution]` for caution scenarios and `[destructive]` for destructive ones (previously only `[destructive]`). Safe scenarios still have no tag.
2. **`--confirm` flag** — only required for `destructive` scenarios. `panic-drill` and `servo-test-sweep` no longer require `--confirm` to run from the CLI; they run directly. The `[caution]` tag in the list output is the only signal that a scenario will move hardware.
3. **JSON listing** — `npm run smoke list --json` returns `severity: 'safe' | 'caution' | 'destructive'` instead of the previous `requiresConfirmation: boolean`.

## Edge cases

- **Connection state changes mid-list-load.** Connect after the page loads. The scenarios remain visible and become clickable when `connected` flips true.
- **Active run blocks clicks.** While a run is in progress (`activeRunId` set in state), clicking any scenario is no-op (button disabled). Verify by starting `panic-drill` and immediately clicking `config-only` — the second click is ignored.
- **Browser refresh.** Refresh the page during a run. The scenario list re-loads from `/api/scenarios`; badges render correctly.
- **Unexpected serial-port close.** Connect to the bench, then physically unplug the USB cable (or otherwise force the OS to close the FD). The cockpit should: (a) surface a "Serial port closed unexpectedly" error in the run-error banner, (b) flip the connection pill back to disconnected, (c) re-enable the port picker and Connect button. Re-plugging the cable and clicking Connect should succeed without restarting the cockpit. **Server-side log check** (with `SMOKE_LOG=state`): you should see one `serial port closed unexpectedly` warn line, not a duplicate of the user-disconnect path.

## Transcript tabs — keyboard accessibility

After at least one scenario has run (so there are multiple tabs):

1. **Tab into the tabstrip.** Press Tab repeatedly until focus lands on the active transcript tab. Only the *active* tab should be reachable via Tab — the others have `tabindex="-1"` (roving tabindex pattern).
2. **Arrow navigation.** With focus on the tablist, press ArrowRight / ArrowLeft. Focus should move to the next/previous tab AND that tab should become active (the panel content updates). Wraps at both ends.
3. **Home / End.** Pressing Home jumps focus + activation to the first tab; End to the last.
4. **Screen-reader announcement.** With NVDA/VoiceOver enabled, focusing a tab should announce the tab name plus its selected state (e.g., "Background, tab, selected, 1 of 3"). The associated panel should be announced when focused, labelled by the tab id.
