# T-035: Open a broken script in the scripter store, and apply repair choices

<!-- File: .docs/tasks/completed/T-035-scripter-store-repairs.md (completed 2026-12-12; PR #160). Branch: feature/T-035-scripter-store-repairs, off the project branch feature/scripter-repair-wizard (PR --base feature/scripter-repair-wizard). PR title: "T-035: Open a broken script in the scripter store, and apply repair choices". -->

## Context

- **Project:** the 1.4.0 scripter repair wizard, third of six (PLAN.md § Scripter repair wizard; spec § Decisions and § Seam session).
- **Today:** `loadScripterData` calls `applyScript`, which marks each script channel's resource unavailable through `setChannelAvailability`. That does `…get(resourceId)!.available = …` and throws "Cannot set properties of undefined (setting 'available')" for a channel that isn't in the list:
  - a disabled channel: `useModuleScriptResources` skips it;
  - a channel filed under the other type after a servo↔digital switch;
  - since T-034, a missing channel (`moduleChannelId` of a deleted row).
- **Swap can't repair either.** `swapChannels` needs the old channel's resource (`getScriptChannelResource`), so reassignment needs a variant that starts from the script channel (spec § How it works today).
- **This task is the store half;** T-036 is the wizard that calls it.
  - **Reassign** moves the channel and all its events to a free channel of the same kind. Plain GPIO and Maestro digital count as the same kind: both are `ScriptChannelType.GPIO` in the resources.
  - **Remove** drops the channel and its events.
  - The wizard collects choices, and **Apply** makes them all at once (Jeff, 2026-12-11). They stay unsaved until Save.
- **Needs:** T-034 (`channelState` on each script channel).
- **From T-033's pre-push review:** `label` is part of the store's `editableSnapshot`, so clearing it (a swap does, and `applyRepairs` does on a reassigned lane) counts as an edit. The API ignores the client's label, so leaving it out of the snapshot would change nothing on save; decide here whether it belongs there.
- **From T-034's pre-push review:**
  - `loadScripterData` sets `script.value` before `applyScript`, which still throws for a broken channel, so `takeSnapshot()` never runs. A snapshot left from an earlier script then makes the store dirty, and closing the load error loops on the unsaved-changes prompt. Since T-034 a script whose module was deleted reaches this too (its GET now succeeds). The tolerant load fixes the order, or the `catch` resets `script.value` and `savedSnapshot`.
  - A Missing lane's `moduleChannel` is the placeholder: empty ids, ModuleType and sub-type `none`. Two missing lanes share `moduleChannel.id === ''`, and the store's lookups by that id (`swapChannels`, `scripter.ts:227,230`; the resource id at `:323`) would match the wrong lane: key repairs on the script channel's `id`. Set a lane aside by `channelState`, never by its `moduleChannel`. A swap must never take a placeholder as its resource either: `moduleChannelTypeFromSubType` maps sub-type `none` to `''`, and `updateChannelValues` (`scripter.ts:299`) would save the other lane with `module_channel_type ''`, which every load then reads as Missing, dropping its spans.
  - `updateChannelValues` (swap) resets `label` but not `channelState`. A swap target is always enabled and of its lane's type, so a repaired lane should end `ok`: decide whether `applyRepairs` sets it.

## Contract (pinned — do not change)

- **Resources tolerate a broken channel** (`composables/useScriptResources.ts`):
  - `setChannelAvailability(resourceId, scriptChannelType, available): boolean` returns false, with a `console.warn`, for a resource that isn't in the list. It never throws.
  - `applyScript(script)` marks only channels whose `channelState` is `ok`. A broken channel is set aside: its own resource (if listed under another type, or later re-enabled) stays as the list has it.
  - Resources still skip disabled channels (seam session), so a disabled channel is never offered as a target.
- **`loadScripterData(id)`** resolves `{ success: true }` for a script with broken channels, as for any other. The caller decides on `brokenChannels`.
- **`brokenChannels: ComputedRef<ScriptChannel[]>`** (store): the loaded script's channels whose `channelState` isn't `ok`.
  - Ordered by location: body, core, dome, then no location (`label.locationName`, which T-033 makes live for a channel that exists).
  - Then by `label.channelName` (`localeCompare`; no label sorts last), then by script channel id, so the order is stable.
- **`repairTargets(scriptChannelId: string, exclude: readonly string[]): ChannelDetails[]`** (store): the list Swap offers today (`getChannelDetailsList(channelType, true)`) for the script channel's `channelType`, at any location, without the resource ids in `exclude`. The wizard passes the targets picked on its other steps.
- **`RepairChoice`**, in `astros_vue/src/models/scripter/repairChoice.ts`:

  ```ts
  export type RepairChoice =
    | { scriptChannelId: string; action: 'reassign'; resourceId: string }
    | { scriptChannelId: string; action: 'remove' };
  ```

- **`applyRepairs(choices: readonly RepairChoice[]): { success: true } | { success: false; error: string }`** (store) is all or nothing. It checks every choice first and changes nothing when one fails. Every choice must hold:
  - there is exactly one choice for each broken channel, and none for a channel that is `ok`;
  - each reassign target is listed and available for the script channel's `channelType`;
  - no target is picked twice.

  Then, for each choice:
  - **remove:** the script channel and its events leave the script.
  - **reassign:** the script channel keeps its `id`.
    - It takes the target resource's `parentModuleId`, `moduleChannelId`, `moduleChannelType` and `moduleChannel`, and `channelState: 'ok'`. Its `channelType` is unchanged.
    - Its `label` becomes null; the next save writes the live one (T-033).
    - Its events go through `convertEventsForChannelType(events, fromSubType, target.channel)`, as `updateChannelValues` does. `fromSubType` is the events' own `moduleSubType`, not the placeholder's `none`. A channel with no events needs none.
    - The target becomes unavailable.
- **After a successful `applyRepairs`,** `brokenChannels` is empty, and the snapshot is unchanged, so `isDirty` is true and leaving prompts as usual (spec: the changes are unsaved until Save).

## Task

- `useScriptResources`: the tolerant `setChannelAvailability` and `applyScript`, TDD.
- The store's `brokenChannels`, `repairTargets` and `applyRepairs`, and the `RepairChoice` type, TDD.
- `applyRepairs` lives beside `swapChannels`. It reuses its conversion, not its resource lookup of the old channel.
- No UI here. Until T-036, `ScripterView` builds the timeline as before, broken channels included.
- Add no QA case. T-036 walks this through the wizard.

## Acceptance criteria

Ticked at the project review, 2026-12-14: the Verification run and the Implementation checklist record each one.

- [x] A script with a disabled, a type-changed and a missing channel loads with `{ success: true }` and no throw. `applyScript` marks only the `ok` channels.
  - Mutation: mark every channel.
- [x] `setChannelAvailability` returns false and warns for an unlisted resource.
- [x] `brokenChannels` orders by location, then name, then id, with no location and no label last.
- [x] `repairTargets` lists free targets of the script channel's type at every location, without the excluded ids. A Maestro digital channel is offered for a GPIO script channel, and the reverse.
- [x] `applyRepairs` refuses each failing case in the Contract and leaves the script, the resources and `brokenChannels` unchanged.
  - Mutation: apply before checking every choice.
- [x] Remove takes out the channel and its events. Reassign keeps the id, takes the target's fields, and makes the target unavailable.
  - From a missing GPIO-kind channel to a Maestro digital channel, its point and span events are converted.
  - Mutation: convert from the placeholder's sub-type.
- [x] After `applyRepairs`, `isDirty` is true and `brokenChannels` is empty.

## Out of scope

- The wizard and the view's wiring: T-036.
- Swap and Remove for a healthy channel: unchanged.
- The upload, the badge, Run: T-037, T-038.
- Pre-existing swap hazards (PLAN.md Backlog, from T-025).

## Verification

- `cd astros_vue && npx vitest run`; `npm run format && npm run lint`; `npm run build`.

## Implementation checklist

- [x] Context's open points, decided at the start (2026-12-12):
  - `label` stays in `editableSnapshot`. It is cleared only together with the lane's channel fields (a swap, a reassign), so it almost never decides `isDirty` alone. The exception (pre-push review): a swap undone by a second swap, between channels of one sub-type or for a lane that started on ESP GPIO, leaves only the cleared label changed, so leaving prompts once more than it needs to, and harmlessly. (A Maestro digital point that round-trips through ESP GPIO comes back with its position, speed and acceleration changed, so there the prompt is earned.) Taking `label` out would need a serializer for that one case.
  - A reassigned lane ends `ok` (the Contract). A swap touches only `ok` lanes (pre-push review), so it never re-points a broken one and `updateChannelValues` sets no state.
  - The snapshot loop (T-034's review): the tolerant `applyScript` fixes it, since the load no longer throws before `takeSnapshot`. A test pins that a broken script loads clean (`isDirty` false).
- [x] `useScriptResources` (`composables/__tests__/useScriptResources.spec.ts` first): `setChannelAvailability` returns false and warns for an unlisted resource, true otherwise; `applyScript` marks only `ok` channels. A `disabled` lane whose channel is listed (turned off between the scripter's two reads, the locations then the script) stays available. Mutation: mark every channel.
- [x] `RepairChoice` (`models/scripter/repairChoice.ts`), exported from `models/scripter/index.ts`.
- [x] Store (`stores/__tests__/scripter.repairs.spec.ts` first):
  - A script with a disabled, a type-changed and a missing lane loads `{ success: true }`, not dirty, also over an earlier script's snapshot (T-034's prompt loop; mutation: no snapshot on load).
  - `brokenChannels`: location, then name, then id; no location and no label last.
  - `repairTargets`: the lane's type at every location, less `exclude`; GPIO ↔ Maestro digital both ways; an unknown lane id gives `[]`.
  - `applyRepairs` refusals: a broken lane with no choice, a choice for an `ok` lane or an unknown id, two choices for one lane, an unlisted or unavailable target, a target picked twice. Each leaves the script, the resources and `brokenChannels` as they were. Mutation: apply before checking every choice.
  - The event conversion is checked first too, on a copy: the converter throws for a payload it can't convert (on a same-kind target, only a hand edit or a Copy's refreshed `isServo` makes one: PLAN.md Backlog), and a throw midway would break all or nothing. Each event converts from its own `moduleSubType`.
  - Remove; reassign (id and `channelType` kept, the target's fields, `ok`, `label` null, the target unavailable); a missing GPIO-kind lane's point and span converted onto a Maestro digital channel (mutation: convert from the placeholder's sub-type); afterwards `isDirty` true and `brokenChannels` empty.
- [x] Verification (2026-12-12, after `81a52f33`'s fixes): `npx vitest run` 94 files, 2,054 tests pass (1 todo); `npm run format && npm run lint` clean, `npx prettier --check --experimental-cli "src/**"` clean; `npm run build` passes. The one API file touched (a test comment) passes `npm run prettier:check` and `lint:fix`. No QA walk: nothing user-facing changes until T-036, which walks the repair (the QA plan's note says what the scripter shows meanwhile).
- [x] Per-commit review: nothing Critical or Important. Fixed:
  - `removeChannel` frees a lane's channel only when the lane was `ok`, as `applyRepairs`' remove does: a broken lane holds nothing, and its channel can be listed and held by a lane added since. Tests for both removes (mutations: always free, never free, the repair's remove frees).
  - Comments: `repairTargets` offers the Add dialog's free list (the Contract's "the list Swap offers" names Swap, but pins the `true` call the code makes, and Swap's own list is every channel); the listed-anyway case is a channel turned off between the two reads, not re-enabled; the converter's JSDoc names `applyRepairs`' dry run.
  - Tests: the T-034 prompt loop pinned over an earlier script's snapshot; `No script loaded.`; fixtures as the API sends them (a JSON copy per load, each lane's stored `moduleChannelType`); a vacuous assertion dropped.
  - Noted for T-036: the refusals are English with internal ids (show them under a translated message); an empty `channelName` sorts first.
  - A second review, of the fix pass: nothing Critical or Important. Fixed: a swap whose other end is a broken lane left that lane's stale state, so `removeChannel` then never freed its new channel; `updateChannelValues` now sets `ok` (mutation: leaves it broken). The prompt-loop test seeds its snapshot with `createNewScript` (mutation: no snapshot on load, now caught by it); the store spec checks a listed disabled lane's channel stays free (mutation: mark every channel); the resources spec sends a missing lane's stored id; comment wording.
- [x] Pre-push review (five agents) against the project branch: nothing Critical. Fixed:
  - `swapChannels` finds only `ok` lanes (code reviewer and silent-failure hunter, Important). It matched a broken lane by its real `moduleChannel`, so a swap onto a type-changed lane's listed channel re-pointed that lane and turned its servo moves into on/off, a saved servo span threw mid-swap, and with a lane added on a broken lane's channel the wrong lane moved. A swap onto a broken lane's channel now takes the unused-channel path and leaves it. This supersedes the second review's `ok` line in `updateChannelValues`, which went. Tests (mutations: either lookup unfiltered).
  - `applyRepairs`: refuses an action that is neither (mutation); logs a refused conversion (mutation); converts before re-pointing a lane; the dry run's comment says why (a throw on a later lane or sub-type would leave earlier ones converted). `repairTargets` warns for an unknown lane id (mutation). A failed load clears the script and snapshot, so leaving doesn't prompt for a script that isn't shown (mutation).
  - Tests: every broken lane removed, adjacent ones included (mutations: a forward loop, a loop that stops at the first); a lane with no events reassigned across sub-types (mutation: one conversion from the first event or the channel); a retry after a refusal and a second Apply after success; a servo span kept and a digital span converted; a script with nothing broken; each refusal's reason pinned; missing and type-changed lanes whose channels are listed stay free (mutation: skip only disabled lanes). 27 mutations, all caught.
  - Comments and docs: the placeholder's id `''`, the listed target's state, `NO_LOCATION_RANK`, the QA plan's "still fails until T-035", the T-035/T-034 references in comments.
  - A review of that fix pass: nothing Critical or Important. Fixed: `getResourceIdByChannelId` gives a broken lane no resource, so Swap on its row can't move a healthy lane added on its channel since (mutation); `createNewScript`'s catch clears the script and snapshot as the load's does (mutation); a comment's overclaim; two checklist decisions above qualified. To the Backlog: a slow load's late result overwrites a newer one. 29 mutations in all, all caught.
  - To T-036 (open decisions for Jeff at its start): the error text (translated wrapper or a code), the targets' location names (`ChannelDetails` has only the UUID), what follows a failed Apply, Apply disabled on first click, a sweep list. To the Backlog: Copy's refreshed `isServo` (Jeff's call), an unchecked `channelState`, an unmarked `ok` lane.
