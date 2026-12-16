import { describe, it, expect } from 'vitest';
import { calculateMaxScroll } from '@/utils/scrollCalculations';
import { timelineScrollWidth } from '@/utils/timelineScroll';
import { ZOOM_LEVELS } from '@/composables/useZoomState';
import {
  CHANNEL_LIST_WIDTH,
  PIXELS_PER_SECOND,
  TIMELINE_DURATION_SECONDS,
  VERTICAL_SCROLL_BAR_WIDTH,
} from '@/composables/timelineConstants';
import { spanBarGeometry } from '@/utils/spanBarLayout';

// The timeline x you can see at the right, with the horizontal scroll at its
// end, as AstrosPixiView scrolls: the viewport is the canvas less the channel
// list, and the vertical scrollbar is drawn over the canvas's last 15 px.
// (timelineScroll.contract.spec.ts checks the view sizes its scroll ranges
// with timelineScrollWidth.)
function visibleRightAtFullScroll(timelineWidth: number, canvasWidth: number): number {
  const viewport = canvasWidth - CHANNEL_LIST_WIDTH;
  const maxScroll = calculateMaxScroll(timelineScrollWidth(timelineWidth), viewport);
  return maxScroll + viewport - VERTICAL_SCROLL_BAR_WIDTH;
}

const levels = ZOOM_LEVELS.map((level) => ({
  label: level.label,
  timelineWidth: (PIXELS_PER_SECOND * TIMELINE_DURATION_SECONDS) / level.scaleMultiplier,
}));
// A laptop canvas, which scrolls at every level; 1828 px, where the farthest
// level's 1572 px of scroll width just fits; and a wide canvas, where the far
// levels don't scroll at all.
const canvasWidths = [1366, 1828, 2560];

describe('timelineScrollWidth', () => {
  it.each(levels)(
    'adds 72 px at the $label zoom level: the 56 px minimum bar, the outer 1 px of its border and the 15 px vertical scrollbar',
    ({ timelineWidth }) => {
      expect(timelineScrollWidth(timelineWidth) - timelineWidth).toBeCloseTo(72, 9);
    },
  );

  it.each(
    levels.flatMap((level) => canvasWidths.map((canvasWidth) => ({ ...level, canvasWidth }))),
  )(
    'at the $label zoom level on a $canvasWidth px canvas, scrolled to the end, the last span and a point at 600 s show whole',
    ({ timelineWidth, canvasWidth }) => {
      const visibleRight = visibleRightAtFullScroll(timelineWidth, canvasWidth);

      // The latest span on the 0.1 s grid, drawn at least 56 px wide, with
      // the outer 1 px of its 2 px border stroke past that.
      const bar = spanBarGeometry(599.9, 600, timelineWidth, TIMELINE_DURATION_SECONDS);
      expect(visibleRight).toBeGreaterThanOrEqual(bar.x + bar.width + 1);

      // A point box at 600 s: PixiChannelEvent's 60 px box, centred on its
      // time, with the outer 1 px of its border.
      expect(visibleRight).toBeGreaterThanOrEqual(timelineWidth + 31);
    },
  );
});
