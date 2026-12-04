// Geometry of a random span's bar on the timeline (T-023; spec
// .docs/specs/20261022-0748-random-span-events-design.md § The bar).
// Pure, so it is unit-tested; PixiSpanEvent draws what it returns.

// The left zone holding the random glyph and the channel-type icon.
export const SPAN_ICON_ZONE_WIDTH = 40;
// Space between the summary and the icon zone, and the bar's right edge.
const SPAN_TEXT_PADDING_X = 8;
// Narrower than this, the summary is hidden rather than cut to "...".
const SPAN_MIN_TEXT_WIDTH = 24;

export interface SpanBarGeometry {
  // The span's start in pixels: a bar is not centred, as a point box is.
  x: number;
  width: number;
}

// Which parts of the bar fit at a width.
export interface SpanBarParts {
  // The icon zone and its divider.
  icons: boolean;
  // Where the servo band starts: after the icon zone, when it shows.
  contentLeft: number;
  textX: number;
  // Room for the summary; 0 hides it.
  textWidth: number;
}

// Times in seconds, like ScriptEvent.time; width is (end − start) /
// duration × timeline width.
export function spanBarGeometry(
  start: number,
  end: number,
  timelineWidth: number,
  durationS: number,
): SpanBarGeometry {
  const pxPerS = timelineWidth / durationS;
  return { x: start * pxPerS, width: Math.max(0, (end - start) * pxPerS) };
}

export function spanBarParts(width: number): SpanBarParts {
  const textX = SPAN_ICON_ZONE_WIDTH + SPAN_TEXT_PADDING_X;
  if (width < SPAN_ICON_ZONE_WIDTH) {
    return { icons: false, contentLeft: 0, textX, textWidth: 0 };
  }
  const room = width - textX - SPAN_TEXT_PADDING_X;
  return {
    icons: true,
    contentLeft: SPAN_ICON_ZONE_WIDTH,
    textX,
    textWidth: room >= SPAN_MIN_TEXT_WIDTH ? room : 0,
  };
}

// The servo band's top and bottom for a position range, in an area
// `height` px tall from `top`, with 100 % at the top. Positions outside
// 0–100 % are clamped to the area. A range the dialog refuses (not two
// numbers with the min below the max) draws no band: a hand edit makes one,
// and so does a digital payload's 0–0 on a lane still typed servo.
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
  lines: string[],
  maxLines: number,
  truncate: (text: string) => string,
): string {
  const limit = Math.max(1, maxLines);
  if (lines.length <= limit) return lines.join('\n');
  const kept = lines.slice(0, limit - 1);
  const last = truncate(lines.slice(limit - 1).join(' ')).replace(/\s+\.\.\.$/, '...');
  return [...kept, last].join('\n');
}
