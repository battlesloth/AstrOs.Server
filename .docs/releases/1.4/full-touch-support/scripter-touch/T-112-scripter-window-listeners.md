---
id: T-112
status: planned
repo: server
backlog: [B095]
pr:
---
# T-112: Remove the scripter's window listeners when it closes

## Context

The scripter's window `mouseup` listener is never removed, so every visit leaves one behind holding the old scene. Touch will add window listeners of its own, so the lifecycle should be right first. The silent failures near the timeline from B129 came with this item.

### B095

- **B095** · P2 · **The window `mouseup` listener is never removed (pre-existing).** `AstrosPixiView.vue` adds it as an anonymous arrow (`(event) => handleGlobalMouseUp(event)`) and removes `handleGlobalMouseUp`, a different function, on unmount, so every scripter visit leaves a listener holding the old scene.
  - From T-029 pre-push review (2026-12-07)
  - Also logged as B122, B129
  - B122's fix: pass the function itself to both `addEventListener` and `removeEventListener`.
  - The scripter's `wheel` listener has a sibling problem: `onUnmounted` removes it through `pixiContainer.value`, which Vue has already set to null, so the removal never runs. Harmless, since the element goes with its listeners, but the code claims it (B122).
  - `onUnmounted` never clears `channelEventBoxes` either (B129).
  - B129's other silent failures near the timeline:
    - `PixiChannelEvent.loadAsset` has no rejection handler, and throws in its callback when Pixi resolves an alias as `null` (`new Sprite(null)`). One bad bundle asset rejects `loadAssets` and leaves the "Loading..." modal up.
    - `ScripterView.doAddEvent` ignores `result.success`, so a refused event still gets a box (typed `NONE`).
    - `useEventBoxes` returns silently when a channel or event isn't found.
    - `AstrosPixiView.doAddEvent` reports a missing app as "row container not found".

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
