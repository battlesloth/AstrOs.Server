// The timeline's horizontal scroll range (T-023). Kept apart from
// timelineConstants, which imports nothing, and from scrollCalculations,
// which serves both axes.
import { VERTICAL_SCROLL_BAR_WIDTH } from '@/composables/timelineConstants';
import { SPAN_MIN_WIDTH } from '@/utils/spanBarLayout';

// How far the timeline scrolls past its end (600 s), so the last events can
// be seen whole: a span's bar is drawn at least SPAN_MIN_WIDTH past its
// start, with its 1 px border outside that, and the vertical scrollbar is
// drawn over the canvas's right edge. A point box at 600 s reaches 31 px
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
