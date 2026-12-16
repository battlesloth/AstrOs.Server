// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// AstrosPixiView can't be mounted here (Pixi, the TDD exception), so its
// scroll wiring is read from the source. Every horizontal scroll range must
// go through timelineScrollWidth, or the overscroll is lost on that path: a
// middle-button drag clamped to the bare width, say, moves the view faster
// than the pointer, and a scroll watcher on the bare width stops the thumb
// short of the end. The vertical ranges use totalContentHeight.
const view = readFileSync(
  fileURLToPath(new URL('../../components/scripter/AstrosPixiView.vue', import.meta.url)),
  'utf8',
).replace(/\s+/g, ' ');

// The content size handed to each scroll calculation in the view.
function contentSizes(): string[] {
  return [
    ...[...view.matchAll(/calculateMaxScroll\( ?([^,]+?) ?,/g)].map((m) => m[1]!),
    ...[...view.matchAll(/calculateViewportRatio\( ?[^,]+?, ?(.+?),? ?\);/g)].map((m) => m[1]!),
    ...[...view.matchAll(/contentSize: ?([^,}]+?) ?,/g)].map((m) => m[1]!),
  ];
}

describe('AstrosPixiView’s scroll wiring', () => {
  it('sizes every horizontal scroll range with timelineScrollWidth', () => {
    const horizontal = contentSizes().filter((size) => size !== 'totalContentHeight');

    // Five max scrolls, two thumb ratios and two drag/resize dimensions: a
    // lost site, or a new one, changes the count.
    expect(horizontal, horizontal.join('\n')).toHaveLength(9);
    for (const size of horizontal) expect(size).toMatch(/^timelineScrollWidth\(/);
  });

  it('maps every scroll position with a max scroll from calculateMaxScroll, not one worked out by hand', () => {
    const maxScrolls = new Set(
      [...view.matchAll(/const (\w+) = calculateMaxScroll\(/g)].map((m) => m[1]!),
    );
    const used = [
      ...view.matchAll(
        /\b(?:clampWorldPosition|calculateScrollOffset|calculateWorldPosition)\( ?[^,]+?, ?([^)]+?) ?,? ?\)/g,
      ),
    ].map((m) => m[1]!);

    expect(used.length).toBeGreaterThan(0);
    for (const max of used) expect(maxScrolls, max).toContain(max);
  });
});
