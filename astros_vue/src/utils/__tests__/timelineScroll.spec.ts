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
function visibleRightAtFullScroll(timelineWidth: number, canvasWidth: number): number {
  const viewport = canvasWidth - CHANNEL_LIST_WIDTH;
  const maxScroll = calculateMaxScroll(timelineScrollWidth(timelineWidth), viewport);
  return maxScroll + viewport - VERTICAL_SCROLL_BAR_WIDTH;
}

const timelineWidths = ZOOM_LEVELS.map(
  (level) => (PIXELS_PER_SECOND * TIMELINE_DURATION_SECONDS) / level.scaleMultiplier,
);
// Laptop to desktop, with the widths around where the farthest zoom's
// 1500 px timeline stops scrolling (1756 px without the overscroll).
const canvasWidths = [1024, 1366, 1600, 1756, 1790, 1920, 2560];

describe('timelineScrollWidth', () => {
  it('adds 56 px: the 40 px minimum bar, its 1 px border and the 15 px vertical scrollbar', () => {
    expect(timelineScrollWidth(1500)).toBe(1556);
  });

  it.each(timelineWidths.flatMap((tw) => canvasWidths.map((cw) => [tw, cw] as const)))(
    'at full scroll, a %i px timeline on a %i px canvas shows the last span and a point at 600 s whole',
    (timelineWidth, canvasWidth) => {
      const visibleRight = visibleRightAtFullScroll(timelineWidth, canvasWidth);

      // The latest span on the 0.1 s grid, drawn at least 40 px wide, with
      // its 1 px border outside that.
      const bar = spanBarGeometry(599.9, 600, timelineWidth, TIMELINE_DURATION_SECONDS);
      expect(visibleRight).toBeGreaterThanOrEqual(bar.x + bar.width + 1);

      // A point box at 600 s: 60 px centred on its time, with a 1 px border.
      expect(visibleRight).toBeGreaterThanOrEqual(timelineWidth + 31);
    },
  );
});
