# Scripter repair wizard — design (planned as 1.4.0; ships in 1.3.0)

Status: **built: T-033–T-038 merged into the project branch by 2026-12-14; ships in the 1.3.0 server release (Jeff, 2026-12-14).** Split into tasks T-033–T-038, 2026-12-11 (seam session; Jeff approved the split and the wire shape). Captured 2026-12-02 (Jeff: "let's capture it now, but I need to get 1.3.0 out"). A builder check ran on 2026-12-02, and Jeff's answers to it are under Decisions; his open questions were settled at the 1.4.0 sizing, 2026-12-11, and the wire shape at the seam session (§ Seam session, below). The tasks ride the project branch `feature/scripter-repair-wizard` (PLAN.md § Scripter repair wizard).

## Intent

A script stops opening when the hardware it was built for changes underneath it. Today the scripter crashes or refuses to load ("Failed to load script: Cannot set properties of undefined (setting 'available')", found in the T-010 QA walk), so the user can't fix the script, only the module config. The wizard turns that dead end into a guided repair: open the script, see what broke, fix each channel, carry on.

It matters more after T-010 and T-026. Their warnings and refusals send the user to "check the Modules page" or "open the script", and opening the script is exactly what breaks today.

## When it appears

When a script is opened in the scripter and any of its channels is:

1. **Disabled:** a GPIO channel or a Maestro channel whose `enabled` is off. The module still exists.
2. **Missing:** the channel's module (UART: generic serial, HCR, Kangaroo, Maestro; or I2C) was deleted, so its channel row is gone.
3. **Type changed:** a Maestro channel switched between servo and digital since the script used it. It is treated like a channel whose module was deleted (Jeff, 2026-12-05; it read "like a disabled channel", 2026-12-02): the wizard lets you reassign or remove it, the events stay as written, and ~~nothing converts them.~~ → nothing converts them to the channel's new type; a reassign converts them only as a swap would, ESP GPIO ↔ Maestro digital (the project review, 2026-12-14).

It runs before the timeline is shown, one broken channel at a time.

## What each step offers (Jeff, 2026-12-02)

- **Reassign** to another channel: the channel and all its events move to the chosen channel.
- **Remove** the channel from the script, with its events.
- **Cancel:** close the scripter with no changes, so the user can re-enable the channel on the Modules page. This only fixes a channel whose module still exists; for a missing one the step says so.

Text sketch (look to be settled with the build):

```
┌─ Fix "T-008 QA" ─────────────────── 1 of 2 ┐
│ QA gpio 2 · core · GPIO                    │
│ This channel is disabled. 1 event.         │
│                                            │
│ Reassign to:  [ QA gpio 3 (core) ▾ ]       │
│                                            │
│ [ Reassign ]  [ Remove channel ]  [ Cancel ]│
└────────────────────────────────────────────┘
```

## Decisions (Jeff, 2026-12-02)

- The wizard and its three choices, as above.
- The three triggers above, with a servo↔digital switch handled like a deleted module's channel (Jeff, 2026-12-05; it was "like a disabled channel", option "a"; "convert to the new type" was rejected because servo positions don't map onto on/off without losing detail).
- **~~Reassign targets are the list Swap offers today~~ → Reassign targets are the Add dialog's free list (T-035; the project review, 2026-12-14):** any free channel of the same script channel type, at any location. Plain GPIO and Maestro digital channels count as the same kind.
- **After T-025:** T-025 converts random spans when swapping between GPIO and Maestro digital channels, so reassignment needs no special case for channels holding spans.
- ~~**A 1.4.0 feature**, after the 1.3.0 release.~~ → It ships in the 1.3.0 server release (Jeff, 2026-12-14).
- **A deleted channel is named by a saved label, with a fallback** (option "b with a fallback"). Once a module is deleted, its channel rows are gone, and the script itself only knows the type and the events. A script that used five servos on a deleted Maestro would otherwise show five near-identical steps, and picking the wrong target sends real moves to the wrong servo.
  - **Label:** each script channel stores the channel name, location and module name, written whenever the script is saved (a migration adds the column or columns). A missing channel's step reads like "Right Pan · body · Maestro ch 1".
  - **Fallback, where there is no label:** show what's left. That is the type, the event count, the Maestro channel number from the events, and a read-only preview of the event times.
- **After the wizard, the changes are unsaved** until the user presses Save. The user sees the result on the timeline before it is written, and leaving prompts about unsaved changes as usual.
- ~~**Remove asks for confirmation**, since the channel's events are lost~~ → the summary is the confirmation (2026-12-11, below).
- **Cancel returns to the Scripts page.**
- **Follow-up: a deleted module gets its own message.** Today T-010's channel warning and T-026's `SCRIPT_CHANNEL_UNAVAILABLE` refusal both say "check the Modules page", for a deleted module too. Once the wizard exists, a deleted module should say "open the script to fix it", because the Modules page can't. This is its own task in the 1.4.0 project, after the wizard. It appends a code to T-026's `ScriptUploadProblem`, which is append-only, plus a toast.
  - Today `getScript` throws for a missing channel row before the converter runs, so the refusal is `SCRIPT_CONVERSION_FAILED`. ~~The upload's strict load must report the missing channel by name instead.~~ → T-037: the upload loads as the scripter does and refuses the channel as `SCRIPT_CHANNEL_NEEDS_REPAIR`.
  - ~~Spans on a deleted module never reach T-010's span path today: the whole script fails to load first. Whether `SpanSkipReason` needs a matching code is that task's question.~~ → T-037: the script loads, and the channel is refused whole, spans included; `SpanSkipReason` gets no code (seam session).

## Decisions (Jeff, 2026-12-11, at the 1.4.0 sizing)

- **No compatible free channel:** the step says so and offers only Remove.
- **Back and a summary:** the user can go Back through the steps. A step's choice is collected, not applied. The last screen is a summary of every choice, with Apply and Cancel. Apply makes the changes in the scripter, where they stay unsaved until Save (above).
- **The summary is the confirmation:** Remove doesn't confirm on its step; Apply on the summary confirms every choice at once.
- **Cancel from any step,** the summary included: it returns to the Scripts page with nothing changed.
- **A type-changed channel's step offers Reassign or Remove only.** It doesn't suggest switching the channel back on the Modules page: "a user should know their droid well enough to decide that on their own."
- **A type-changed channel's upload refusal says to open the script to fix it,** as the deleted module's will (the follow-up above): fixing the script is the correct action.
- **Step order:** by location (body, core, dome), then channel name.
- **The Scripts page flags a script that needs repair** (a badge), and a playlist holding one warns: its own task in the 1.4.0 project, after the wizard.
- **No special handling for a stale tab** (a channel deleted while its script is open in another tab).
- **"Disabled" means "never moves":** an AstrOs.ESP task makes a disabled Maestro channel ignore point commands (today `MaestroModule::QueueCommand` ignores `enabled`; AstrOs.ESP Backlog, `MaestroModule` hygiene). The server then refuses an upload with point events on a disabled Maestro channel, as it already does for a disabled GPIO channel (T-026), in the upload-messages task, not before. AstrOs.ESP T-015 ships in ESP v1.3.0 (Jeff: hold RC.1 for it), so until the server's 1.4.0 such an upload succeeds and those points don't play. The test slider still moves a disabled channel (Jeff: scripts only), and a reload that disables a driven output turns it off.

## My calls (from the builder check, 2026-12-02; Jeff can overrule at planning)

- **~~Only the scripter's load tolerates missing channels~~ → The scripter's load, and since T-037 the upload's, tolerates missing channels.** The scripter gets a load path that returns a script whose channel rows are gone, with those channels marked as missing, instead of throwing. ~~Run, Copy and upload keep the strict load~~ → Run and Copy keep the strict load (upload takes the scripter's, to refuse each channel that needs repair as its own problem: T-037's Contract, 2026-12-11) and ~~refuse a broken script~~ → refuse a script whose channel row is gone, so Run can't quietly play an old copy of it and Copy can't duplicate it. A disabled or type-changed channel loads: Copy duplicates its script, flag included, and T-038 disables the Scripts page's Run for it (2026-12-13). So this is a separate load path, not a change to `getScript` alone.
  - Today `getScript` throws `NoResultError`: `readMaestroChannel` and the other `read*Channel` use `executeTakeFirstOrThrow`. The scripter then shows "Failed to load script". (→ Since T-034 the scripter loads with `getScriptAllowingMissing`, which reads such a channel as missing.)
  - How the state is represented on the wire is the builder's call (see Open questions).
- **The label migration backfills** every script channel whose channel still exists when it runs. Only modules deleted before 1.4.0 fall back to the "what's left" view, rather than every script not saved since the upgrade.
  - A label can lag behind a rename made after the script's last save. The step shows it as the name the channel had.
- The Modules page **not warning** before deleting a module that scripts use stays out of scope (Backlog).

## Approaches considered

1. **Repair wizard when the script opens** (chosen: Jeff's request). It forces every broken channel to be resolved before editing, saving or testing, which fits "a script plays whole or not at all" (T-026).
2. **Open the scripter with broken channels flagged on the timeline**, fixed from each channel's menu. Lighter, but easy to miss, and a half-repaired script could be saved and tested.
3. **Prevent it at the source**: the Modules page refuses or warns before disabling, deleting or retyping a channel that scripts use. Complementary rather than a replacement: config changes for real reasons, and scripts already broken still need a way back. Backlog.

## How it works today (2026-12-02, for the builder)

- **Resources** (the scripter's channel list) are built in the browser by `useModuleScriptResources`, which skips disabled GPIO and Maestro channels (`if (!ch.enabled) continue;`). A Maestro channel is filed as `SERVO` or `GPIO` by its current `isServo`.
- **Loading** (`stores/scripter.ts` `loadScripterData`) calls `applyScript`, which marks each script channel's resource unavailable through `useScriptResources.setChannelAvailability`. That does `…get(resourceId)!.available = …` and throws for a channel that isn't in the list: disabled, or filed under the other type after a servo↔digital switch.
- **Swap** (`stores/scripter.ts` `swapChannels`) needs the old channel's resource (`getScriptChannelResource`) and fails without it, so reassignment needs a variant that starts from the script channel. Event conversion between GPIO and Maestro digital is `useEventConverter`. Since T-025 it converts spans too, in place: the timeline's boxes hold the store's event objects, so a reassignment variant must keep them, not copy them.
- **Module deletion** happens when the Modules page saves (`removeStaleUartModules` and the I2C equivalent delete the module and its channel rows). `script_channels` rows aren't touched, since there's no foreign key to the channel, so they point at nothing.
- **GPIO channels are never deleted**, since migration 0 seeds ten per location; they're only disabled. A UART or I2C module's resource has no `enabled`, so those are only ever missing, never disabled.
- **Upload:** T-026 refuses an upload whose point events can't be converted. Today a missing channel row fails in `getScript`, so it is a `SCRIPT_CONVERSION_FAILED` refusal. If the server loads missing channels as marked (above), the converter can report ~~`SCRIPT_CHANNEL_UNAVAILABLE`~~ → `SCRIPT_CHANNEL_NEEDS_REPAIR` (T-037) instead.
- **A type-changed channel isn't refused today** (checked 2026-12-05). The converter never reads the script channel's type. A span follows the channel's current setting, but a point event goes out unchanged: `convertMaestroEvent` has no servo/digital branch, so a servo move is sent to a digital output, and a digital on/off (saved as position 2500 or 500, speed 0) is sent as a servo move. The scripter can't open such a script either (`applyScript`, above). Treated like a deleted module, ~~the upload's strict load must refuse it~~ → T-037 refuses it as `SCRIPT_CHANNEL_NEEDS_REPAIR`.

## Constraints

- **Safety:** never drop events silently. Remove is explicit and confirmed by the summary's Apply; reassign moves every event (Jeff's all-or-nothing rule, T-026).
- **Accessibility:** CLAUDE.md requires moving focus to the new content when a wizard step changes, an accessible name on every control, and `role="alert"` or `aria-live` for status text.
- **i18n:** every string from `enUS.json`.
- **Components:** one component per folder, named `Astros<Domain><Type>` (memory).
- **Spans:** they stay best-effort (T-010). A reassigned channel's spans convert through T-025.

## Open questions

None. The last one, the wire shape, was settled at the seam session (below).

## Seam session (2026-12-11; Jeff approved the split and the wire shape)

- **Wire shape (my call, approved):** the API works out each script channel's state in one pure function, `scriptChannelState`: `ok`, `disabled`, `missing` or `typeChanged`. It sends the state on every script channel, with a label. The scripter's load, the upload's refusal and the Scripts page's badge all use that function, and the browser only shows its result. Working the state out in the browser was rejected: the badge and the upload need the server's copy anyway, so it would put one rule in two languages.
  - A Maestro channel that is both disabled and switched servo↔digital is `typeChanged`: re-enabling it wouldn't fix the script.
  - Only GPIO and Maestro channels can be `disabled`. A UART or I2C module's channel can only be `missing`.
- **Resources still skip disabled channels.** The scripter's channel list keeps leaving them out, so they are never offered as a target. A broken channel is set aside at load, and the wizard repairs it before the timeline is built.
- **The label is live where it can be.** A script channel whose channel still exists is sent with its current name, location and module name. A missing one is sent with the label saved at its last save, or none. Save writes the label from the stored rows, not from the request. A missing channel saved again keeps the label it had.
- **Run is blocked on a flagged script** (Jeff approved, 2026-12-11): Run plays the controllers' stored copy, and for a type-changed channel that sends servo moves to what is now a digital output. The Scripts page's Run is disabled for a script that needs repair. Remote triggers (the Screen, the mobile remote, playlists) are unchanged: PLAN.md Backlog.
- **`SpanSkipReason` needs no new code:** a missing or type-changed channel refuses the whole upload, so its spans never reach the span path.
- **Tasks**, each a PR into the project branch, in this order:
  1. **T-033** — save a label on each script channel (migration `m012`, backfill, written on save; API).
  2. **T-034** — each script channel's state, and a scripter load that tolerates missing channels (API, both models).
  3. **T-035** — the scripter store opens a broken script and applies repair choices (Vue).
  4. **T-036** — the wizard component, shown before the timeline (Vue).
  5. **T-037** — upload refusals for a channel that needs repair, and for points on a disabled Maestro channel (API, Vue).
  6. **T-038** — the Scripts page's repair badge, the playlist warning, and Run blocked (API, Vue).
