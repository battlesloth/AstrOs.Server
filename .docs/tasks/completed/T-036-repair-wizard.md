# T-036: Show the repair wizard before the timeline when a script has broken channels

<!-- File: .docs/tasks/completed/T-036-repair-wizard.md (completed 2026-12-13; PR #161). Branch: feature/T-036-repair-wizard, off the project branch feature/scripter-repair-wizard (PR --base feature/scripter-repair-wizard). PR title: "T-036: Show the repair wizard before the timeline when a script has broken channels". -->

## Context

- **Project:** the 1.4.0 scripter repair wizard, fourth of six (PLAN.md § Scripter repair wizard). The spec's § What each step offers, § Decisions (2026-12-02 and 2026-12-11) and § Constraints are this task's requirements. Read them whole.
- **Why:** a script stops opening when the hardware it was built for changes underneath it. The user can then fix only the module config, not the script. The wizard turns that dead end into a guided repair: open the script, see what broke, fix each channel, carry on.
- **The look is settled with the build** (spec: "look to be settled with the build"). Jeff is often away from his desk, so the mockup goes up as a claude.ai artifact.
- **Mockup approved (Jeff, 2026-12-13):** the canvas "T-036 repair wizard mockup" (claude.ai artifact `J9Lv1UvMWH7eKRpcTvjb1G`), on the app's own Tailwind + DaisyUI `winter` CSS. From his review:
  - **Badges:** Disabled amber (`badge-warning`), Type changed blue (`badge-info`), Module deleted pink (`badge-error`). The text carries the state; the colour is a second cue.
  - **Remove's hint:** "Removes {count} events from the script."
  - **Responsive, and only the middle scrolls:** the box is 11/12 of the viewport wide up to 36rem, and at most the viewport's height less 2rem. The header is pinned (the title, "{n} of {m}" or "Review", the progress bar, and the step's heading: the channel, or "Check your changes" on the summary), as is the footer (Back, Cancel, Apply). Only what lies between scrolls; `.modal-box`'s own scroll is turned off. Narrow widths wrap: the select above Reassign, Remove's hint under its button, a summary row's choice under its channel.
  - **The rest as drawn:** a step reads the badge and event count, the reason (a type-changed lane names the direction, from the lane's own type: "switched from servo to digital"), Reassign (a labelled select of "{name} ({location})" and its button), an "or" divider, and Remove. The summary lists each channel beside its choice. A refused Apply shows "Repairs not applied" with the store's reason under it in small monospace, over the summary with Apply disabled.
- **Needs:** T-035 (`brokenChannels`, `repairTargets`, `applyRepairs`, `RepairChoice`) and T-033 (the label).
- **From T-033's pre-push review (Jeff, 2026-12-13: drop the repeat, add the channel number; the Contract's heading is amended):** for a Kangaroo, UART or I2C channel the label's `channelName` is the module's name, the same as `moduleName`, so "{channelName} · {location} · {moduleName}" repeated it ("Periscope · dome · Periscope"). The label carries no Maestro channel number, unlike the spec's "Right Pan · body · Maestro ch 1" example. A `channelName` can be the empty string: Jeff, 2026-12-13, it counts as no name, and shows as "<No Name>".
- **From T-034's pre-push review:** keep Save and Test (which saves first) out of reach while any lane is unrepaired. On a Missing lane a save drops each Maestro event's channel number (PLAN.md Backlog), and an event added to it copies the placeholder's sub-type `none`, which makes the script unopenable on the next load, by either load (Backlog).
- **From T-035's reviews:**
  - **Error text (Jeff, 2026-12-12: a translated message, the reason underneath).** `applyRepairs`' refusals are English and quote internal ids (script channel and resource ids), as `swapChannels`' are; a wizard bug, a hand edit or a Copy's refreshed `isServo` (PLAN.md Backlog) reaches one. On a refusal, show a translated message (e.g. "The repairs couldn't be applied. Nothing was changed.") with the store's reason under it in small text, as it comes, for bug reports. T-035's `error: string` stays. `AstrosAlertModal` documents `details` as already-translated lines: amend that doc if the reason goes there, or show it another way.
  - **Target location names (Jeff, 2026-12-12: the name goes into each list entry).** The Contract shows "each target's location", but `ChannelDetails` carries only `locationId`, the location's UUID (`models/scripter/channelDetails.ts`). Add `locationName` to `ChannelDetails`, filled by `useScriptResources` where it builds the list (it holds every location), so the wizard shows it as given; the Add and Swap dialogs ignore it. The wizard's props stay as pinned.
  - **After a failed Apply (Jeff, 2026-12-13: back to the summary; the Contract is amended).** Closing the error modal must not fall through to building the timeline with broken lanes on it (Save, Test and the swap hazards come back). A refusal changes nothing, so `brokenChannels` still has every lane and the wizard stays on its summary with every choice kept.
  - **Disable Apply on its first click.** A second `applyRepairs` with the same choices is refused ("No broken channel …"), so a double click would show an error over a repair that worked. It stays disabled until the summary is entered again (Back, then forward): `applyRepairs` judges the same choices on the same script the same way, so a retry unchanged would only be refused again, and the props stay as pinned.
  - **Sort of an empty name (Jeff, 2026-12-13: `''` counts as no name).** `brokenChannels` sorted a label whose `channelName` is `''` first in its location (T-035's Contract compares any label's name). It now sorts as unnamed: after the named steps of its location, then by id. This amends T-035's merged sort rule, in `stores/scripter.ts` and its spec.
  - **Swap sets broken lanes aside** (T-035's pre-push review). A swap onto a broken lane's listed channel treats it as unused and leaves the broken lane as it is. Swap on a broken lane's own row is refused: `getResourceIdByChannelId` gives it no resource, and the view shows its "Failed to get resource ID" error. Until this wizard keeps broken lanes off the timeline, the rest of the timeline (add, Save, Test) still reaches them; the gate closes that.
  - **Sweep when the wizard lands:** these say the scripter can't open such a script, or point at the wizard: PLAN.md Backlog's "A save of a missing Maestro lane…" and "A point event saved with sub-type 0…", `.docs/qa/scripter-script-test.md` (the disabled-channel step's "can't open"), and `.docs/qa/random-span-events.md` case 15 step 11.

## Contract (pinned — do not change)

- **Component:** `AstrosScriptRepairWizard`, in `astros_vue/src/components/modals/scripter/scriptRepairWizard/`, with `AstrosScriptRepairWizard.vue`, `AstrosScriptRepairWizard.stories.ts` and `types.ts`, exported from the folder's parent `index.ts`.
  - Props: `scriptName: string`; `channels: ScriptChannel[]` (the store's `brokenChannels`, already ordered); `targetsFor: (scriptChannelId: string, exclude: readonly string[]) => ChannelDetails[]` (the store's `repairTargets`).
  - Emits: `apply(choices: RepairChoice[])` and `cancel()`.
  - The component holds the choices. Nothing reaches the store until `apply`.
- **Steps:** one per channel, in the given order, headed "Fix "{scriptName}"" with "{n} of {m}". Each step shows:
  - **The channel:** from its label, "{channelName} · {location} · {moduleName}" (the parts that are present), amended 2026-12-13 (Jeff):
    - `moduleName` is left out when it equals `channelName` ("Periscope · dome").
    - A Maestro channel's module part ends with "ch {n}" ("Right Pan · body · Body Maestro ch 3"), numbered as the Modules page numbers it: from the lane's channel when it still exists (Disabled, Type changed), else from its events' `channel` (Missing), and left off when neither has one.
    - An empty `channelName` shows as "<No Name>" (`scripter.repair.*`).

    With no label, the fallback: the channel type, the event count, the Maestro channel number when its events carry one, and a read-only list of the event times.
  - **Why:**
    - Disabled: the channel is disabled, and Cancel lets you re-enable it on the Modules page.
    - Missing: its module was deleted.
    - Type changed: it was switched between servo and digital. No hint to switch it back (Jeff, 2026-12-11).
  - **The event count.**
  - **Reassign:** a select of `targetsFor(id, targets picked on the other steps)`, with each target's location, and a Reassign button. With no target, the step says there is no free channel of that kind and offers only Remove (Jeff, 2026-12-11).
  - **Remove channel:** records the choice with no confirmation of its own.
  - **Back** (not on the first step), and **Cancel**.
- **A recorded choice moves to the next step,** and the last step moves to the summary. Back returns to the previous step with its choice shown, and it can be changed.
- **Summary:** each channel with its choice ("Reassign to {target} ({location})" or "Remove, {count} event(s)"), then Apply, Back and Cancel. Apply emits `apply` with one choice per channel. The summary is the confirmation (Jeff, 2026-12-11).
- **Cancel, on any step or the summary,** emits `cancel`. The view then goes to `/scripts` with nothing changed.
- **`ScripterView`:** after a successful `loadScripterData`, if `brokenChannels` isn't empty, the view shows the wizard instead of building the timeline.
  - On `apply`, it calls `applyRepairs`. On success it builds the timeline from the repaired script, as today. On failure it shows the error modal: a translated message, with the store's error under it as it comes (Jeff, 2026-12-12). Closing it leaves the wizard on its summary, every choice kept (amended 2026-12-13, Jeff).
  - Leaving after Apply prompts about unsaved changes as usual.
  - A script with no broken channels opens as today, with no wizard.
- **Accessibility:**
  - The dialog has `role="dialog"`, `aria-modal`, and `aria-labelledby` its heading.
  - On each step change, focus moves to the new step's heading.
  - Every control has an accessible name, and the select has a `<label for>`.
  - The no-target text is `role="status"`.
- **i18n:** every string is under `scripter.repair.*` in `enUS.json`, with named interpolation. Jeff settles the wording during the walk.

## Task

1. **Mockup first:** a claude.ai artifact showing one step of each kind, the no-target step, the fallback view and the summary, on the app's DaisyUI theme. Jeff's call on the look before the component is built.
2. **The component**, built with `frontend-design:frontend-design`.
   - **TDD for the flow** (component specs): step order and count; Reassign, Remove, Back and Cancel; the excluded targets; the summary; `apply`'s payload.
   - **Layout** is verified by hand (TDD exception).
3. **The story:** each state, the fallback, no target, and the summary.
4. **`ScripterView` wiring**, with a view spec: wizard shown or not; apply success and failure; cancel goes to `/scripts`.
5. **QA,** `scripter-repair-wizard.md`. Write each case against the channels in the QA database, by their scripter names (memory: QA steps match config).
   - Case 3: a disabled GPIO channel, reassigned.
   - Case 4: a type-changed Maestro channel, removed.
   - Case 5: a deleted Maestro module with labels, reassigning two of its channels, so the second step's list leaves out the first's pick.
   - Case 6: a deleted module with no label (null its `label_*` by SQL): the fallback view.
   - Case 7: no free channel of the kind, so only Remove is offered.
   - Case 8: Back changes a choice; Cancel from a step and from the summary leaves the database unchanged.
   - Case 9: after Apply the timeline shows the repaired channels; leaving prompts; Save and reopen opens with no wizard.
   - Case 10 (added by the per-commit review): a refused Apply, from a Copy whose digital lane's spans became servo spans, reassigned to ESP GPIO; the original's reassign works.

## Acceptance criteria

- [x] Jeff approved the mockup (2026-12-13).
- [x] A script with broken channels opens the wizard, one step per channel in `brokenChannels` order. A script without any opens as today.
- [x] Each step shows the label or the fallback, why the channel is broken, and the event count. With no target only Remove is offered.
- [x] A target picked on one step isn't offered on another.
- [x] Back keeps and can change a choice. The summary lists every choice, and Apply emits one per channel.
- [x] Cancel from any step or the summary goes to `/scripts`, and nothing is saved.
- [x] After Apply, the timeline shows the repaired script and the store is dirty. Save, then reopening, shows no wizard.
- [x] Focus moves to each new step's heading, and every control has an accessible name. Every string comes from `enUS.json`.
- [x] QA cases 3–10 written, and walked with Jeff.

## Out of scope

- Upload refusals: T-037. The Scripts page's badge and Run: T-038.
- Converting events between servo and digital (rejected, spec § Decisions).
- A stale tab (Jeff, 2026-12-11: no special handling).
- Suggesting a switch back on the Modules page for a type-changed channel (Jeff, 2026-12-11).

## Verification

- `cd astros_vue && npx vitest run`; `npm run format && npm run lint`; `npm run build`; the story renders in Storybook.
- **QA walk with Jeff:** cases 3–10, from a web page generated from the plan (`~/.claude/CLAUDE.md`). Use the built API on a fresh copy of the QA database. Each case's Modules page change is made by hand or by SQL as the case says.

## Implementation checklist

- [x] Context's open decisions, settled by Jeff at the start (2026-12-12 and 2026-12-13): the error text, the targets' location names, the heading's parts, a failed Apply, an empty name.
- [x] Mockup artifact (one step of each kind, the no-target step, the fallback view, the summary, the refused-Apply modal, two phone widths); Jeff approved the look 2026-12-13, after one round (badge colours, Remove's hint, a responsive box whose middle alone scrolls).
- [x] `ChannelDetails.locationName`, filled by `useScriptResources` (its spec first).
- [x] `brokenChannels`: an empty `channelName` sorts as unnamed (`stores/__tests__/scripter.repairs.spec.ts` first; mutation: compare `''` as a name).
- [x] `AstrosScriptRepairWizard` (component spec first, `frontend-design:frontend-design`):
  - Step order and count, "{n} of {m}"; the heading's rules (repeat dropped, Maestro "ch {n}" from the channel or the events, "<No Name>"); the fallback view.
  - Reassign, Remove, Back (choice kept and changeable), Cancel from a step and from the summary.
  - Targets exclude the picks of the other steps; no target → only Remove, `role="status"`.
  - Summary and `apply`'s payload; Apply disabled after a click until the summary is entered again.
  - Focus to each new step's heading; `role="dialog"`, `aria-modal`, `aria-labelledby`; the select's `<label for>`.
- [x] The story: each state, the fallback, no target, the summary.
- [x] `ScripterView` wiring (view spec first): wizard shown or not; apply success builds the timeline; failure shows the modal and keeps the summary; cancel goes to `/scripts`.
- [x] Sweep (Context, "Sweep when the wizard lands").
- [x] QA `scripter-repair-wizard.md` cases 3–10, against the QA database's channels (case 10, a refused Apply, from the per-commit review: a Copy reaches it).
- [x] Verification (2026-12-13): `npx vitest run` 96 files, 2121 passed; `npm run format && npm run lint` and the CI prettier check clean; `npm run build` exit 0; every story renders in Storybook at 1280 × 800 and 390 × 660. The walk is its own item below.
- [x] Per-commit review (2026-12-13): no Critical. Fixed: the refused Apply walked (case 10), tests for a later step's pick, channel 0, the unknown state, the badge colours, every fallback name and the "or" divider (all mutation-checked), `isSpanEvent` for the times, no empty times block, the alert's raw reason in small monospace (`AstrosAlertModal`'s `reason`, as the mockup drew it), and the alert's title and reason cleared on each Apply. Left: the "no free channel" wording when the free ones are picked on other steps (Jeff, in the walk), and focus and formatting beyond the Contract (PLAN.md Backlog).
- [x] Pre-push review (five agents) against the project branch (2026-12-13): no Critical. Fixed:
  - a timeline that fails to build (after Apply or on load) now shows an alert, with Save in reach, not a loading modal that can't close (`showTimeline`);
  - a double click on Remove no longer records the next step too; a null event payload no longer blanks the wizard; `apply()` and `choiceText()` are exhaustive over `StepChoice`;
  - the alert is `role="alertdialog"`, `aria-modal` and labelled, so WebKit/VoiceOver reaches it over the wizard (it takes no focus yet: Backlog); `'Initializing...'` is a locale key; a refused Apply is logged with every choice;
  - tests: a real-load view block (Reassign through `repairTargets`, the leave guard after Apply, none on Cancel), the loading modal's close, Apply only on the summary, every target picked elsewhere, a missing-key guard on the component spec (all mutation-checked);
  - QA case 5's module name (`New Maestro Module`) and phone height, comment drift.
  Left in PLAN.md's Backlog: `applyRepairs`' second conversion, the "no free channel" fallbacks, the view's literal English. For Jeff in the walk: the refused message's next step, and "no free channel" when the free ones are picked on other steps.
  - The fix pass's own per-commit review: the new-script path gets the same guard (its empty timeline kept: the store can still hold an earlier visit's script), every alert goes through `showError()` (so a title or reason can't reach a later error raised behind an open alert), the loading modal's key pinned, once-queued mocks reset between tests. The Remove guard's cost (a deliberate click within the double-click time is ignored) is noted in its comment.
- [x] QA walk with Jeff, cases 3–10 (2026-12-13): every case passes, from the walk page (claude.ai artifact `KoxaYokuy6vEQjMQxRgCQQ`), with the built API on fresh copies of the QA database (cases 3–9 on one, case 10 on its own).
  - One finding, fixed in `a1c352b6`: after a refused Apply, **Apply** was disabled, as designed, but still blue, so it read as broken. `styles.css` forced `.btn-primary` blue and white with `!important`, which beat DaisyUI's disabled look on every primary button in the app. The override now skips disabled buttons (its `:not()` list mirrors DaisyUI's), so every disabled primary button greys out: the wizard's Apply and Reassign, Add Module's Add, the event modals' Save, the channel swap and script test modals, Remote Control Config's Save until a change, and `AstrosWriteButton` while read-only. A headless Chromium check measured the grey when disabled and the same blue (`#2a5a97`, hover `#2f445c`) when enabled. Its per-commit review found nothing Critical or Important. QA cases 3 and 10 now check the grey.
  - Jeff's calls: the refused alert's text stays as it is (no next step added); case 5's "There’s no free servo channel" on a step whose free channels are picked on other steps passed with no change asked.
  - The walk also saw that closing the refused alert leaves focus on the page body (already in PLAN.md's Backlog, from the per-commit review). The `!important` overrides' other side effects went to the Backlog.
  - Verification at `a1c352b6`: `npx vitest run` 96 files, 2137 passed, 1 todo; `npm run format && npm run lint` and the CI prettier check clean; `npm run build` exit 0 (its one CSS warning, DaisyUI's `@property`, is there at the base too).
- [x] PR #161 review (Copilot, 2026-12-13), two findings:
  - Fixed: a Cancel leaves the broken script in the store, and the next visit showed its Save and Test behind the loading modal (it blocks the mouse, not the keyboard) until the load returned, since `repairing` starts false. The header is now gated on `brokenChannels` instead of `repairing`. A view test (an earlier broken script with two broken lanes, the next load pending) failed first; a second covers `/scripter/0`, where the empty timeline closes the loading modal before `createNewScript` replaces the script. Mutations of the gate (`true`, `>= 0`, `!== 1`, `< 2`, the old `!repairing`) are all caught. QA case 8 step 8 checks it with the network throttled. Its per-commit review: nothing Critical or Important; its Minors (the new-script window, a realistic disabled fixture, the comments, the QA step, the slow-load Backlog item's symptom) fixed. The same window with an earlier healthy script goes to PLAN.md's Backlog (Jeff).
  - Backlog (Jeff): two Maestro modules at one location both offer a `Channel 0`, shown alike in the wizard (`Channel 0 (body)`) and, before T-036, in the Add Channel and Swap dialogs; to be fixed in all three pickers together.
