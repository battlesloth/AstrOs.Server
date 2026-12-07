// The timeline's horizontal scroll range (T-023). Kept apart from
// timelineConstants, which imports nothing, and from scrollCalculations,
// which serves both axes.
import { VERTICAL_SCROLL_BAR_WIDTH } from '@/composables/timelineConstants';
import { SPAN_MIN_WIDTH } from '@/utils/spanBarLayout';

// How far the timeline scrolls past its end (600 s), so the last events can
// be seen whole: 72 px. A span's bar is drawn at least SPAN_MIN_WIDTH (56 px)
// wide from its start, so a short span near the end reaches up to 56 px past
// 600 s (a longer one ends at its own end), with the outer 1 px of its 2 px
// border stroke (PixiSpanEvent) past that; and the vertical scrollbar (15 px)
// is drawn over the canvas's right edge. A point box at 600 s reaches 31 px
// past, so it fits too. The rows and the ruler still end at 600 s.
export const TIMELINE_END_OVERSCROLL = SPAN_MIN_WIDTH + 1 + VERTICAL_SCROLL_BAR_WIDTH;

/**
 * The width the timeline scrolls across: its own width and the room past its
 * end. Use it for the horizontal scroll range and thumb, and the timeline's
 * own width for time ↔ pixel mapping.
 */
export function timelineScrollWidth(timelineWidth: number): number {
  return timelineWidth + TIMELINE_END_OVERSCROLL;
}
