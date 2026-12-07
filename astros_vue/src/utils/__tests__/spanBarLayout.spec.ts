import { describe, it, expect } from 'vitest';
import {
  SPAN_HANDLE_WIDTH,
  SPAN_MIN_WIDTH,
  limitLines,
  spanBandY,
  spanBarGeometry,
  spanBarParts,
} from '@/utils/spanBarLayout';

// 600 s timeline; 36000 px is the closest zoom (60 px/s), 1500 px the farthest (2.5 px/s).
const DURATION_S = 600;

describe('the bar’s widths', () => {
  it('has an 8 px handle inside each end, around the 40 px icon zone: at least 56 px', () => {
    expect(SPAN_HANDLE_WIDTH).toBe(8);
    expect(SPAN_MIN_WIDTH).toBe(56);
  });
});

describe('spanBarGeometry', () => {
  it.each([
    ['closest zoom', 36000, 600, 300],
    ['second zoom level', 18000, 300, 150],
    ['tenth zoom level', 2000, 33.33, 16.67],
    ['farthest zoom', 1500, 25, 12.5],
  ])(
    'a 10–15 s span at the %s (a %i px timeline) starts %f px in and is %f px long',
    (_zoom, timelineWidth, x, spanWidth) => {
      const geometry = spanBarGeometry(10, 15, timelineWidth, DURATION_S);
      expect(geometry.x).toBeCloseTo(x, 2);
      expect(geometry.spanWidth).toBeCloseTo(spanWidth, 2);
    },
  );

  it.each([
    // at the closest zoom (60 px/s): span, drawn width, start, end
    ['5 s', 300, 10, 15],
    ['0.93 s (exactly 56 px)', 56, 10, 10 + 56 / 60],
    ['0.9 s', 56, 10, 10.9],
    ['0.1 s', 56, 10, 10.1],
  ])('a %s span is drawn %i px wide, never narrower than 56 px', (_case, width, start, end) => {
    expect(spanBarGeometry(start, end, 36000, DURATION_S).width).toBeCloseTo(width, 6);
  });

  it('a span that ends at 600 s has its true end at the timeline edge', () => {
    const { x, spanWidth } = spanBarGeometry(590, 600, 36000, DURATION_S);
    expect(x + spanWidth).toBe(36000);
  });

  it('a short span ending at 600 s is drawn on past the timeline edge', () => {
    // 0.5 s at 2.5 px/s is 1.25 px, drawn 56 px: the extra width all lies
    // past the edge, in the room the timeline scrolls past its end
    // (TIMELINE_END_OVERSCROLL, timelineScroll.spec.ts).
    const { x, width, spanWidth } = spanBarGeometry(599.5, 600, 1500, DURATION_S);
    expect(x + spanWidth).toBe(1500);
    expect(x + width).toBeCloseTo(1554.75, 6);
  });

  it('a span starting at 0 s is not centred on its start, as a point box is', () => {
    expect(spanBarGeometry(0, 5, 36000, DURATION_S).x).toBe(0);
  });

  it('an end before the start (only a hand edit makes one) has no length, and is drawn at the minimum', () => {
    const geometry = spanBarGeometry(15, 10, 36000, DURATION_S);
    expect(geometry.spanWidth).toBe(0);
    expect(geometry.width).toBe(56);
    expect(geometry.x).toBe(900);
  });

  it('an end that isn’t a number has no length, and is drawn at the minimum', () => {
    const geometry = spanBarGeometry(10, NaN, 36000, DURATION_S);
    expect(geometry.spanWidth).toBe(0);
    expect(geometry.width).toBe(56);
  });
});

// The contents sit between the handles (T-028): the divider at x 48, shown
// from 64 px, where it is 8 px clear of the end handle; the summary from x
// 56, 8 px clear of the divider, ending 8 px clear of the end handle.
describe('spanBarParts', () => {
  it.each([
    // width, divider, summary width (0: none)
    [56, false, 0],
    [63.9, false, 0],
    [64, true, 0],
    [95.9, true, 0],
    [96, true, 24],
    [300, true, 228],
  ])('a %f px bar: divider %s, summary %f px wide', (width, divider, textWidth) => {
    const parts = spanBarParts(width);
    expect(parts.divider).toBe(divider);
    expect(parts.text?.width ?? 0).toBeCloseTo(textWidth, 6);
  });

  it.each([96, 300])(
    'a %f px bar’s summary starts at x 56, after the handle, the icon zone and the padding',
    (width) => {
      expect(spanBarParts(width).text?.x).toBe(56);
    },
  );

  it('a bar too narrow for the summary has no text place at all', () => {
    expect(spanBarParts(95.9).text).toBeNull();
  });
});

describe('spanBandY', () => {
  // The band area is 78 px tall from y = 4; 100 % is its top.
  it.each([
    [20, 100, 4, 66.4],
    [0, 100, 4, 82],
    [35, 65, 31.3, 54.7],
  ])('positions %i to %i run from y %f to y %f', (minPos, maxPos, top, bottom) => {
    const band = spanBandY(minPos, maxPos, 4, 78);
    expect(band?.top).toBeCloseTo(top, 6);
    expect(band?.bottom).toBeCloseTo(bottom, 6);
  });

  it('clamps positions outside 0–100 % to the band area', () => {
    expect(spanBandY(-10, 150, 4, 78)).toEqual({ top: 4, bottom: 82 });
  });

  it.each([
    ['a min above the max', 80, 20],
    ['an empty range, which validation refuses (a digital payload has 0–0)', 0, 0],
    ['a min that is not a number', NaN, 100],
    ['a max that is not finite', 0, Infinity],
  ])('draws no band for %s', (_case, minPos, maxPos) => {
    expect(spanBandY(minPos, maxPos, 4, 78)).toBeNull();
  });
});

describe('limitLines', () => {
  const truncate = (text: string) => `${text.slice(0, 5)}...`;

  it.each([
    ['fewer lines than the limit', ['ab', 'cd'], 3, 'ab\ncd'],
    ['exactly the limit', ['ab', 'cd', 'ef'], 3, 'ab\ncd\nef'],
    [
      'more: the rest is joined onto the last line and cut',
      ['ab', 'cd', 'ef gh', 'ij'],
      3,
      'ab\ncd\nef gh...',
    ],
    ['one line', ['ab', 'cd', 'ef'], 1, 'ab cd...'],
    ['a limit below one, read as one', ['ab', 'cd'], 0, 'ab cd...'],
  ])('%s', (_case, lines, maxLines, expected) => {
    expect(limitLines(lines, maxLines, truncate)).toBe(expected);
  });

  it('drops a space left before the "..."', () => {
    expect(limitLines(['a', 'move 15'], 1, () => 'a move ...')).toBe('a move...');
  });
});
