import { describe, it, expect } from 'vitest';
import { limitLines, spanBandY, spanBarGeometry, spanBarParts } from '@/utils/spanBarLayout';

// 600 s timeline; 36000 px is the closest zoom (60 px/s), 1500 px the farthest (2.5 px/s).
const DURATION_S = 600;

describe('spanBarGeometry', () => {
  it.each([
    ['closest zoom', 36000, 600, 300],
    ['second zoom level', 18000, 300, 150],
    ['farthest zoom', 1500, 25, 12.5],
  ])('a 10–15 s span at the %s starts at its start and spans its length', (_zoom, width, x, w) => {
    const geometry = spanBarGeometry(10, 15, width, DURATION_S);
    expect(geometry.x).toBeCloseTo(x, 3);
    expect(geometry.width).toBeCloseTo(w, 3);
  });

  it('a span that ends at 600 s ends at the timeline edge', () => {
    const { x, width } = spanBarGeometry(590, 600, 36000, DURATION_S);
    expect(x + width).toBe(36000);
  });

  it('a span starting at 0 s is not centred on its start, as a point box is', () => {
    expect(spanBarGeometry(0, 5, 36000, DURATION_S).x).toBe(0);
  });

  it('an end before the start (only a hand edit makes one) draws no width, not a negative one', () => {
    expect(spanBarGeometry(15, 10, 36000, DURATION_S).width).toBe(0);
  });
});

describe('spanBarParts', () => {
  it.each([
    // width, icons, band left, summary width
    [14, false, 0, 0],
    [39.9, false, 0, 0],
    [40, true, 40, 0],
    [79.9, true, 40, 0],
    [80, true, 40, 24],
    [300, true, 40, 244],
  ])(
    'a %f px bar: icons %s, band from %i px, summary %f px wide',
    (width, icons, contentLeft, textWidth) => {
      const parts = spanBarParts(width);
      expect(parts.icons).toBe(icons);
      expect(parts.contentLeft).toBe(contentLeft);
      expect(parts.textWidth).toBeCloseTo(textWidth, 6);
    },
  );

  it('the summary starts after the icon zone, padded', () => {
    expect(spanBarParts(300).textX).toBe(48);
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
    ['a max that is not a number', 0, Infinity],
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
