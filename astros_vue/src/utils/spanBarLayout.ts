// Geometry of a random span's bar on the timeline (T-023; spec
// .docs/specs/20261022-0748-random-span-events-design.md § The bar).
// Pure, so it is unit-tested; PixiSpanEvent draws what it returns.

// The left zone holding the random glyph and the channel-type icon.
export const SPAN_ICON_ZONE_WIDTH = 40;
// A bar is never drawn narrower than its icon zone, so a short span can be
// seen, clicked and told apart from a point (Jeff, 2026-12-04). It must not
// exceed the icon zone: PixiSpanEvent lays the divider and summary out
// against the drawn width, so on a wider minimum they would run past the
// greyed-out true end. (The icons and a servo's band stay in the zone,
// whatever the minimum.)
export const SPAN_MIN_WIDTH = SPAN_ICON_ZONE_WIDTH;
// Space between the summary and the icon zone, and the bar's right edge.
const SPAN_TEXT_PADDING_X = 8;
// Narrower than this, the summary is hidden rather than cut to "...".
const SPAN_MIN_TEXT_WIDTH = 24;

export interface SpanBarGeometry {
  // The span's start in pixels: a bar is not centred, as a point box is.
  x: number;
  // The width drawn: the span's, but at least SPAN_MIN_WIDTH.
  width: number;
  // The span's own length in pixels: x + spanWidth is its true end. Less
  // than width when the bar is drawn wider than the span.
  spanWidth: number;
}

// Which parts of the bar fit at a width. The icon zone always does.
export interface SpanBarParts {
  // The line between the icon zone and the rest, from 48 px (the zone plus
  // the text padding); at the minimum width it would sit on the right border.
  divider: boolean;
  // Where the summary goes, or null when it doesn't fit.
  text: { x: number; width: number } | null;
}

// Times in seconds, like ScriptEvent.time; a span's length in pixels is
// (end − start) / duration × timeline width. An end before the start (only
// a hand edit makes one), or a NaN in memory, has no length, and still draws
// at the minimum. (A stored end that isn't a number arrives as null: a point.)
export function spanBarGeometry(
  start: number,
  end: number,
  timelineWidth: number,
  durationS: number,
): SpanBarGeometry {
  const pxPerS = timelineWidth / durationS;
  // Not Math.max(0, …), which passes NaN through.
  const length = (end - start) * pxPerS;
  const spanWidth = length > 0 ? length : 0;
  return { x: start * pxPerS, width: Math.max(SPAN_MIN_WIDTH, spanWidth), spanWidth };
}

export function spanBarParts(width: number): SpanBarParts {
  const textX = SPAN_ICON_ZONE_WIDTH + SPAN_TEXT_PADDING_X;
  const room = width - textX - SPAN_TEXT_PADDING_X;
  return {
    divider: width >= textX,
    text: room >= SPAN_MIN_TEXT_WIDTH ? { x: textX, width: room } : null,
  };
}

// The servo band's top and bottom for a position range, in an area
// `height` px tall from `top`, with 100 % at the top. Positions outside
// 0–100 % are clamped to the area. No band is drawn unless both positions
// are finite numbers with the min below the max; on a servo lane only a hand
// edit stores anything else.
export function spanBandY(
  minPos: number,
  maxPos: number,
  top: number,
  height: number,
): { top: number; bottom: number } | null {
  if (!Number.isFinite(minPos) || !Number.isFinite(maxPos) || minPos >= maxPos) {
    return null;
  }
  const y = (pos: number) => top + (1 - Math.min(Math.max(pos, 0), 100) / 100) * height;
  return { top: y(maxPos), bottom: y(minPos) };
}

// Keeps wrapped lines to maxLines (at least one): the rest is joined onto
// the last line kept, which truncate cuts to fit, ending in "...". A space
// left before the "..." is dropped.
export function limitLines(
  lines: readonly string[],
  maxLines: number,
  truncate: (text: string) => string,
): string {
  const limit = Math.max(1, maxLines);
  if (lines.length <= limit) return lines.join('\n');
  const kept = lines.slice(0, limit - 1);
  const last = truncate(lines.slice(limit - 1).join(' ')).replace(/\s+\.\.\.$/, '...');
  return [...kept, last].join('\n');
}
