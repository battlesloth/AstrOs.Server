# T-034: Send each script channel's state, and load a script whose channels are missing

<!-- File: .docs/tasks/completed/T-034-script-channel-state.md (completed 2026-12-12; PR #159). Branch: feature/T-034-script-channel-state, off the project branch feature/scripter-repair-wizard (PR --base feature/scripter-repair-wizard). PR title: "T-034: Send each script channel's state, and load a script whose channels are missing". -->

## Context

- **Project:** the 1.4.0 scripter repair wizard, second of six (PLAN.md § Scripter repair wizard; spec § Seam session).
- **Why:** the scripter can't open a script whose channel is disabled, missing or switched servo↔digital (spec § How it works today).
  - **Missing:** `getScript` throws `NoResultError`. Each `read*Channel` uses `executeTakeFirstOrThrow`, and `readScriptChannels` calls them through `configScriptChannel` (removed by T-034).
  - **Disabled or type-changed:** the load succeeds, and the browser then crashes in `setChannelAvailability`. That crash is T-035's.
- **Wire shape (seam session, approved):** the API works out each script channel's state in one pure function and sends it with the script. The scripter's load, the upload's refusal (T-037) and the badge (T-038) all use it.
- **Only the scripter's load tolerates a missing channel** (spec § My calls). Run and Copy keep the strict `getScript`, which still throws, so Run can't play a broken script and Copy can't duplicate one. The converter also keeps it until T-037.
- **Needs:** T-033 (the stored label, returned for a missing channel).

## Contract (pinned — do not change)

- **`ScriptChannelState`**, a string enum in `astros_api/src/models/scripts/script_channel_state.ts`. Its values are wire codes, append only:

  ```ts
  export enum ScriptChannelState {
    Ok = 'ok',
    Disabled = 'disabled',
    Missing = 'missing',
    TypeChanged = 'typeChanged',
  }
  ```

  Vue mirrors it in `astros_vue/src/enums/scripts/scriptChannelState.ts`, with a drift spec that reads the API source (T-026's pattern for `ScriptUploadProblem`).
- **`scriptChannelState(channelType: ScriptChannelType, moduleChannel: BaseChannel | undefined): ScriptChannelState`**, a pure function in `astros_api/src/scripting/script_channel_state.ts`. The first rule that matches wins:
  1. ~~`moduleChannel` is undefined (the channel row is gone) → `Missing`.~~ Amended (Jeff, 2026-12-14, at the project review: a caller judging a loaded lane got `Ok`): `moduleChannel` is undefined or a `MissingChannel` (the channel row is gone, or its type is one the server doesn't load) → `Missing`.
  2. A `MaestroChannel` whose `isServo` disagrees with `channelType` (`SERVO` means servo; `GPIO` means digital) → `TypeChanged`. A channel that is also disabled is `TypeChanged`: re-enabling it wouldn't fix the script.
  3. A `GpioChannel` or `MaestroChannel` whose `enabled` is false → `Disabled`.
  4. Otherwise → `Ok`. A UART or I2C channel is never `Disabled`.
- **`ScriptChannel.channelState: ScriptChannelState`**, in both models. A save ignores it in the request.
- **`ScriptRepository.getScript(id)`:** it still throws `NoResultError` for a missing channel row (Run, Copy and, until T-037, the converter). It now sets `channelState` on every channel it returns.
- **`ScriptRepository.getScriptAllowingMissing(id): Promise<Script>`** is the same load, except that a channel whose row is gone is returned rather than thrown:
  - `channelState: 'missing'` and T-033's stored label (or null).
  - `moduleChannel`: the placeholder `readScriptChannels` already builds ~~(`new BaseChannel('', '', '', ModuleType.none, ModuleSubType.none, false)`)~~ → `new MissingChannel()`, a `BaseChannel` subclass with no field of its own, so its JSON is unchanged (Jeff, 2026-12-14, at the project review: a caller judging a loaded lane got `Ok`).
  - Its events as stored. A span is judged by its own sub-type: `supportsRandomSpan` still applies, but it isn't compared with the channel's sub-type, which is unknown.
  - Only `NoResultError` is tolerated. Any other read failure still throws.
- **`GET /api/scripts?id=`** (`scripts_controller.ts` `getScript`) answers from `getScriptAllowingMissing`. Its only caller is the scripter's `loadScripterData`.

## Task

- **API:**
  - The enum and the function, TDD.
  - Set `channelState` in `readScriptChannels`, for both loads.
  - `getScriptAllowingMissing`, sharing the channel read with `getScript` (one private read that takes a "tolerate missing" flag).
  - Switch the route.
- **Vue:** the enum mirror, its drift spec, and the field on `ScriptChannel`.
  - Until T-035, opening a broken script still fails in the browser.
  - A new script (`createNewScript`) has no channels. `addChannel` sets `channelState: 'ok'`.
- **Smoke test:** add `channelState: 'ok'` (as the enum) to any fixture that builds a `ScriptChannel`.
- **QA:** `scripter-repair-wizard.md` case 2, the API's view of each state. Call `GET /api/scripts?id=` (curl with a minted JWT, `reference_bench_api_curl`) on a QA script after each change:
  - disable a GPIO channel;
  - disable a Maestro channel;
  - switch a Maestro channel servo↔digital;
  - delete a Maestro module.

  Expected: `channelState` and the label for each channel.

## Acceptance criteria

- [x] `scriptChannelState` returns each state for each case in its rule list, including a disabled, switched Maestro channel (`typeChanged`), a disabled GPIO channel, and a UART channel (never `disabled`).
  - Mutation: swap rules 2 and 3.
- [x] `getScript` sets `channelState` on every channel and still throws `NoResultError` for a missing row.
- [x] `getScriptAllowingMissing` returns a missing channel with `channelState: 'missing'`, its stored label, the placeholder `moduleChannel`, and its point and span events.
  - A non-`NoResultError` read failure still throws. Mutation: tolerate every error.
- [x] The route answers a script with a deleted module's channel with 200 and the missing channel.
- [x] Vue's mirror matches the API (drift spec), and `addChannel` sets `channelState: 'ok'`.
- [x] QA case 2 written.

## Out of scope

- Opening a broken script in the scripter, and repairing it: T-035 and T-036.
- The converter's load and the upload's refusals: T-037. The converter keeps `getScript` here.
- `needsRepair` on the script list: T-038.
- Run and Copy: unchanged. They keep the strict load.

## Verification

- `cd astros_api && npx vitest run`; `npm run prettier:write && npm run lint:fix`; `npm run build`.
- `cd astros_vue && npx vitest run`; `npm run format && npm run lint`; `npm run build`.
- `cd astros_smoke_test && npm run prettier:write && npm run lint:fix && npm run typecheck`.
- **By hand:** QA case 2 on a fresh copy of the QA database with the built API.

## Implementation checklist

- [x] `ScriptChannelState` enum (`models/scripts/script_channel_state.ts`), exported from `models/index.ts`.
- [x] `scriptChannelState` (`scripting/script_channel_state.test.ts` first): each rule, a disabled switched Maestro channel, a disabled GPIO channel, UART/I2C/Kangaroo never `disabled`. Mutation: swap rules 2 and 3.
- [x] `ScriptChannel.channelState` (API model); `channelState: ScriptChannelState.Ok` on the typed API fixtures that build one.
- [x] `readScriptChannels(scriptId, allowMissing)`: one private read for both loads. It sets `channelState` from the channel it read, or from `undefined` when the row is gone (or the type is unknown, which already loads as the placeholder today and so reads as `missing`).
  - `allowMissing` tolerates `NoResultError` only. A missing channel keeps the placeholder `moduleChannel`, T-033's stored label, and its events; its spans aren't compared with a channel sub-type (`readScriptEvents` takes `undefined` for a gone row). The strict load's comparison, an unknown type's included, is unchanged.
  - Tests first: `getScript` states on every channel; still throws `NoResultError`; `getScriptAllowingMissing` returns the missing channel (state, label, placeholder, point and span events); a non-`NoResultError` read failure still throws (mutation: tolerate every error).
- [x] Save ignores the request's `channelState`: nothing stores it. A test pins that a loaded `channelState` round-trips as computed, not as sent.
- [x] `GET /api/scripts?id=` answers from `getScriptAllowingMissing` (controller test: a deleted module's channel gives 200 and the missing channel).
- [x] Vue: `enums/scripts/scriptChannelState.ts`, its drift spec (`enums/__tests__/scriptChannelState.spec.ts`), `ScriptChannel.channelState`, `addChannel` sets `ScriptChannelState.Ok` (test first), fixtures.
- [x] Smoke test: no fixture builds a `ScriptChannel` today (checked 2026-12-12); typecheck it anyway, since it imports API models.
- [x] QA: `scripter-repair-wizard.md` case 2 written, its expected output taken from a dry run (SQL in place of the Modules page) on a scratch copy of the QA database with the built API.
- [x] QA case 2 walked on a fresh QA copy with the built API (2026-12-12, with Jeff; `show` run for him after each Save): every step passes. At Jeff's request steps 7–10 moved onto `Channel 7` (Disabled → Output gives `typeChanged`; back to Disabled stays `typeChanged`), so `Right Pan` keeps the bench head's servo limits; the plan was updated to match. Step 12: three `loaded as missing` warnings per `show`, one per Maestro lane, with the script, lane and channel ids, and every lane's events and spans equal to a backup taken before the delete. Copy refused (`NoResultError`, 500) and made no copy.
- [x] Per-commit review: nothing Critical. Fixed: QA case 2's Maestro steps (one select, Disabled/Servo/Output, so "switched and off" is Output then Disabled), a test for the scripter's load dropping a mismatched span on a channel it can read (mutation: `allowMissing ? undefined : …`), comment drift (an unknown type is also Missing; a span with no payload is still dropped; a browser-added lane starts ok), converter fixtures derive their state, and the Copy test ties its 500 to `NoResultError`. Backlog: a save of a missing Maestro lane drops its events' channel number.
- [x] Pre-push review (five agents, then a per-commit review of the fix pass): nothing Critical in the code. Fixed:
  - Both loads warn once per channel they load as missing (`getScript` only for an unknown type), with the script, lane and channel ids (pino `warn`), and both loads read the channel through one table of readers (`CHANNEL_READERS`), so the save path and the load share `readModuleChannelIfPresent`.
  - A channel of a type the server doesn't load now loads in the scripter as `getScript` loads it, its spans dropped: the Contract's "the same load, except that a channel whose row is gone is returned". a9757c6d kept them.
  - Tests: a null label on a missing lane, an unknown script id still throws (load and route), and the warnings; by-design error and warn lines are silenced. Mutations: tolerate every error, tolerate under the strict load, row-gone spans compared with none, unknown-type spans kept, no warning, a reader dropped.
  - Comments: `getScriptAllowingMissing`, the placeholder (classify by `channelState`, never `moduleChannel`), the enum headers, `loadScript`'s log prefixes.
  - Docs: QA case 2's control names and the warning as a pass condition. Backlog: the Maestro channel-number item's reach and fix, plus three new items. Notes for T-035, T-036 and T-037.
- [x] Verification (2026-12-12): API 1,632 tests (93 files), prettier and lint clean (11 older warnings), build; Vue 2,010 tests (1 todo), format and lint clean, build; smoke test prettier, lint and typecheck; QA case 2 by hand.
