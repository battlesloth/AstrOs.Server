import { describe, it, expect } from 'vitest';
import {
  compareDefaultLayer,
  cycleLayer,
  groupAt,
  layerControlX,
  layerPosition,
  overlapGroups,
  overlapStretches,
  overlapStripes,
  stretchAt,
  type LaneBox,
} from '@/utils/laneLayers';

// Extents are in row pixels. A point box is 60 px wide, centred on its time;
// a bar starts at its span's start and is at least 56 px wide (T-028).
function pointBox(id: string, time: number, pxPerS: number): LaneBox {
  const centre = time * pxPerS;
  return { id, kind: 'point', time, left: centre - 30, right: centre + 30 };
}

function spanBox(id: string, time: number, left: number, right: number): LaneBox {
  return { id, kind: 'span', time, left, right };
}

describe('overlapStretches', () => {
  it('finds nothing when no boxes overlap: points at 6.0 and 8.5 s at 60 px/s', () => {
    const boxes = [pointBox('p6', 6, 60), pointBox('p85', 8.5, 60)];
    expect(boxes.map((b) => [b.left, b.right])).toEqual([
      [330, 390],
      [480, 540],
    ]);

    expect(overlapStretches(boxes)).toEqual([]);
  });

  it('finds the shared stretch of two points at 8.0 and 8.5 s at 60 px/s', () => {
    const boxes = [pointBox('p8', 8, 60), pointBox('p85', 8.5, 60)];
    expect(boxes.map((b) => [b.left, b.right])).toEqual([
      [450, 510],
      [480, 540],
    ]);

    expect(overlapStretches(boxes)).toEqual([{ left: 480, right: 510, ids: ['p8', 'p85'] }]);
  });

  it('keeps the input order for boxes at the same time: two points at 11 s, given b then a', () => {
    const boxes = [pointBox('b', 11, 60), pointBox('a', 11, 60)];

    expect(overlapStretches(boxes)).toEqual([{ left: 630, right: 690, ids: ['b', 'a'] }]);
  });

  // Given in both orders: the later one first puts its start before the
  // other's end in the sort.
  it.each([
    ['in time order', ['s1', 's2']],
    ['the later first', ['s2', 's1']],
  ])(
    'finds nothing for spans that only touch, %s: [0, 5] and [5, 10] s at 60 px/s',
    (_name, order) => {
      const all = { s1: spanBox('s1', 0, 0, 300), s2: spanBox('s2', 5, 300, 600) };
      const boxes = order.map((id) => all[id as keyof typeof all]);

      expect(overlapStretches(boxes)).toEqual([]);
    },
  );

  it('splits at a box ending where another starts, under a third, with no stretch of all three', () => {
    // A covers [0, 600]; B ends at 300 where C starts. C is given before B.
    const boxes = [spanBox('A', 0, 0, 600), spanBox('C', 5, 300, 600), spanBox('B', 0, 0, 300)];

    expect(overlapStretches(boxes)).toEqual([
      { left: 0, right: 300, ids: ['A', 'B'] },
      { left: 300, right: 600, ids: ['A', 'C'] },
    ]);
  });

  it('finds two stretches in a chain: points at 100, 120 and 140 s at 2.5 px/s', () => {
    const boxes = [pointBox('A', 100, 2.5), pointBox('B', 120, 2.5), pointBox('C', 140, 2.5)];
    expect(boxes.map((b) => [b.left, b.right])).toEqual([
      [220, 280],
      [270, 330],
      [320, 380],
    ]);

    expect(overlapStretches(boxes)).toEqual([
      { left: 270, right: 280, ids: ['A', 'B'] },
      { left: 320, right: 330, ids: ['B', 'C'] },
    ]);
  });

  it('splits one stripe where the boxes covering it change: points at 100, 110 and 120 s at 2.5 px/s', () => {
    const boxes = [pointBox('A', 100, 2.5), pointBox('B', 110, 2.5), pointBox('C', 120, 2.5)];
    expect(boxes.map((b) => [b.left, b.right])).toEqual([
      [220, 280],
      [245, 305],
      [270, 330],
    ]);

    expect(overlapStretches(boxes)).toEqual([
      { left: 245, right: 270, ids: ['A', 'B'] },
      { left: 270, right: 280, ids: ['A', 'B', 'C'] },
      { left: 280, right: 305, ids: ['B', 'C'] },
    ]);
  });

  it('counts a widened bar’s greyed-out tail: a span [10, 11] s at 2.5 px/s drawn 56 px, and a point at 40 s', () => {
    // the span is 2.5 px long from x 25, drawn to x 81; the point is [70, 130]
    const boxes = [spanBox('span', 10, 25, 81), pointBox('point', 40, 2.5)];

    expect(overlapStretches(boxes)).toEqual([{ left: 70, right: 81, ids: ['span', 'point'] }]);
  });

  it('gives ids in time order, not in the order the boxes are given or by where they start', () => {
    // At 2.5 px/s a point at 11 s starts at x −2.5, left of a span from 10 s
    // starting at x 25; the span is still first, being earlier.
    const boxes = [pointBox('point', 11, 2.5), spanBox('span', 10, 25, 81)];

    expect(overlapStretches(boxes)).toEqual([{ left: 25, right: 57.5, ids: ['span', 'point'] }]);
  });

  it('finds the stretches from a shuffled order of boxes', () => {
    const boxes = [pointBox('C', 140, 2.5), pointBox('A', 100, 2.5), pointBox('B', 120, 2.5)];

    expect(overlapStretches(boxes)).toEqual([
      { left: 270, right: 280, ids: ['A', 'B'] },
      { left: 320, right: 330, ids: ['B', 'C'] },
    ]);
  });

  // Each bad extent lies on A's [220, 280], so one taken in would show.
  it.each([
    ['no width', 250, 250],
    ['a right before its left', 270, 230],
    ['a NaN left', NaN, 260],
    ['an infinite right', 250, Infinity],
  ])('leaves out a box with %s, which covers nothing', (_name, left, right) => {
    const boxes = [
      pointBox('A', 100, 2.5),
      { id: 'bad', kind: 'point' as const, time: 110, left, right },
    ];

    expect(overlapStretches(boxes)).toEqual([]);
  });

  it('returns 999 stretches for a thousand boxes in one chain (a size check, not a timing one)', () => {
    // each box overlaps only the next: [10i, 10i + 15]
    const boxes = Array.from({ length: 1000 }, (_, i) => spanBox(`b${i}`, i, i * 10, i * 10 + 15));

    const stretches = overlapStretches(boxes);

    expect(stretches).toHaveLength(999);
    expect(stretches[0]).toEqual({ left: 10, right: 15, ids: ['b0', 'b1'] });
    expect(stretches[998]).toEqual({ left: 9990, right: 9995, ids: ['b998', 'b999'] });
  });

  it('finds every stretch of the thousand-box chain with stretchAt, at its left, middle and right', () => {
    const boxes = Array.from({ length: 1000 }, (_, i) => spanBox(`b${i}`, i, i * 10, i * 10 + 15));
    const stretches = overlapStretches(boxes);

    const misses = stretches.filter(
      (s) =>
        stretchAt(stretches, s.left) !== s ||
        stretchAt(stretches, (s.left + s.right) / 2) !== s ||
        stretchAt(stretches, s.right) !== null,
    );

    expect(misses).toEqual([]);
  });
});

describe('overlapStripes', () => {
  it('draws one stripe for one stretch', () => {
    const stretches = overlapStretches([pointBox('p8', 8, 60), pointBox('p85', 8.5, 60)]);

    expect(overlapStripes(stretches)).toEqual([{ left: 480, right: 510 }]);
  });

  it('joins stretches that touch into one stripe', () => {
    const stretches = overlapStretches([
      pointBox('A', 100, 2.5),
      pointBox('B', 110, 2.5),
      pointBox('C', 120, 2.5),
    ]);

    expect(overlapStripes(stretches)).toEqual([{ left: 245, right: 305 }]);
  });

  it('keeps stretches with a gap between them apart', () => {
    const stretches = overlapStretches([
      pointBox('A', 100, 2.5),
      pointBox('B', 120, 2.5),
      pointBox('C', 140, 2.5),
    ]);

    expect(overlapStripes(stretches)).toEqual([
      { left: 270, right: 280 },
      { left: 320, right: 330 },
    ]);
  });

  it('keeps stretches apart across any gap, however narrow: only touching joins', () => {
    const stretches = [
      { left: 0, right: 10, ids: ['a', 'b'] },
      { left: 10.001, right: 20, ids: ['b', 'c'] },
    ];

    expect(overlapStripes(stretches)).toEqual([
      { left: 0, right: 10 },
      { left: 10.001, right: 20 },
    ]);
  });

  it('draws nothing for no stretches', () => {
    expect(overlapStripes([])).toEqual([]);
  });
});

describe('stretchAt', () => {
  const stretches = overlapStretches([
    pointBox('A', 100, 2.5),
    pointBox('B', 110, 2.5),
    pointBox('C', 120, 2.5),
  ]);

  it.each([
    [245, ['A', 'B']],
    [269.9, ['A', 'B']],
    [270, ['A', 'B', 'C']],
    [279.9, ['A', 'B', 'C']],
    [280, ['B', 'C']],
    [304.9, ['B', 'C']],
  ])('gives the stretch under x %s, its left included', (x, ids) => {
    expect(stretchAt(stretches, x)?.ids).toEqual(ids);
  });

  it.each([
    ['its right end', 305],
    ['just left of the first stretch', 244.9],
    ['far past the last', 10_000],
    ['NaN', NaN],
  ])('gives null at %s', (_name, x) => {
    expect(stretchAt(stretches, x)).toBeNull();
  });

  it('gives null on a lane with no stretches', () => {
    expect(stretchAt([], 100)).toBeNull();
  });
});

describe('compareDefaultLayer', () => {
  const point = (time: number) => ({ kind: 'point' as const, time });
  const span = (time: number) => ({ kind: 'span' as const, time });

  it('puts a span below a point, whatever their times', () => {
    expect(compareDefaultLayer(span(50), point(10))).toBeLessThan(0);
    expect(compareDefaultLayer(point(10), span(50))).toBeGreaterThan(0);
  });

  it('puts the earlier of two points below', () => {
    expect(compareDefaultLayer(point(10), point(12))).toBeLessThan(0);
    expect(compareDefaultLayer(point(12), point(10))).toBeGreaterThan(0);
  });

  it('puts the earlier of two spans below', () => {
    expect(compareDefaultLayer(span(10), span(12))).toBeLessThan(0);
    expect(compareDefaultLayer(span(12), span(10))).toBeGreaterThan(0);
  });

  it('gives 0 for the same kind at the same time, for the caller to put the newer box above', () => {
    expect(compareDefaultLayer(point(10), point(10))).toBe(0);
    expect(compareDefaultLayer(span(10), span(10))).toBe(0);
  });
});

// The ▲▼ control (T-030): n of m, counted in time order, and which box ▲ or ▼
// brings up. The time order is a group's ids; the layer order is the lane's
// ids bottom to top, and may hold ids from outside the group.
describe('layerPosition', () => {
  it('counts the top box’s place in time order, ignoring ids outside the group: [a, b] under [x, a, b] → 2', () => {
    expect(layerPosition(['a', 'b'], ['x', 'a', 'b'])).toBe(2);
  });

  it('finds the top box wherever it is in time order: [a, b, c] under [b, c, a] → 1', () => {
    expect(layerPosition(['a', 'b', 'c'], ['b', 'c', 'a'])).toBe(1);
  });

  it('reads the top box from the end of the layer order, past ids outside the group: [a, b] under [b, a, x] → 1', () => {
    expect(layerPosition(['a', 'b'], ['b', 'a', 'x'])).toBe(1);
  });

  it('throws when the layer order holds none of the ids', () => {
    expect(() => layerPosition(['a', 'b'], ['x', 'y'])).toThrow();
  });
});

describe('cycleLayer', () => {
  it.each([
    ['[a, b] with b on top, up', 'a', ['a', 'b'], ['a', 'b'], 'up'],
    ['[a, b] with b on top, down', 'a', ['a', 'b'], ['a', 'b'], 'down'],
    ['[a, b, c] with c on top, up (wrapping)', 'a', ['a', 'b', 'c'], ['a', 'b', 'c'], 'up'],
    ['[a, b, c] with c on top, down', 'b', ['a', 'b', 'c'], ['a', 'b', 'c'], 'down'],
    ['[a, b, c] under [b, c, a], up', 'b', ['a', 'b', 'c'], ['b', 'c', 'a'], 'up'],
    ['[a, b, c] under [b, c, a], down (wrapping)', 'c', ['a', 'b', 'c'], ['b', 'c', 'a'], 'down'],
    [
      '[a, b, c] with b on top and ids outside, up',
      'c',
      ['a', 'b', 'c'],
      ['x', 'a', 'c', 'b', 'y'],
      'up',
    ],
  ] as const)('%s → %s', (_name, raised, timeOrder, layerOrder, direction) => {
    expect(cycleLayer(timeOrder, layerOrder, direction)).toBe(raised);
  });

  it('throws when the layer order holds none of the ids', () => {
    expect(() => cycleLayer(['a', 'b'], ['x'], 'up')).toThrow();
  });
});

describe('layerControlX', () => {
  it.each([
    ['centred on the stripe', { left: 480, right: 510 }, { left: 0, right: 1000 }, 453],
    ['kept inside the lane’s left end', { left: 0, right: 30 }, { left: 0, right: 1000 }, 0],
    [
      'centred on the visible part, kept inside the right end',
      { left: 980, right: 1100 },
      { left: 0, right: 1000 },
      916,
    ],
    [
      'centred on the visible part of a stripe scrolled half out of view, kept inside',
      { left: 450, right: 520 },
      { left: 500, right: 1500 },
      500,
    ],
    [
      'centred on the visible part of a stripe past the left end, not on the whole stripe',
      { left: 400, right: 700 },
      { left: 500, right: 1500 },
      558,
    ],
    [
      'centred on the visible part of a stripe past the right end, not on the whole stripe',
      { left: 900, right: 1300 },
      { left: 0, right: 1000 },
      908,
    ],
  ])('%s', (_name, stripe, visible, x) => {
    expect(layerControlX(stripe, 84, visible)).toBe(x);
  });

  it('keeps the control’s left end in view when the lane is narrower than the control', () => {
    expect(layerControlX({ left: 100, right: 120 }, 84, { left: 100, right: 150 })).toBe(100);
  });
});

// The ▲▼ control's groups (Jeff, 2026-12-08): one for each stripe, holding
// every box in any of its stretches.
describe('overlapGroups', () => {
  // QA gpio's first four events on the QA copy at the farthest zoom, 2.5 px/s:
  // points at 5 and 20 s, and bars from 5.1 and 20.1 s drawn 56 px wide.
  function qaGpioCluster(): LaneBox[] {
    return [
      pointBox('p5', 5, 2.5),
      spanBox('s51', 5.1, 12.75, 68.75),
      pointBox('p20', 20, 2.5),
      spanBox('s201', 20.1, 50.25, 106.25),
    ];
  }

  it('gives one stretch as one group, with its boxes: points at 8.0 and 8.5 s at 60 px/s', () => {
    expect(overlapGroups([pointBox('p8', 8, 60), pointBox('p85', 8.5, 60)])).toEqual([
      { left: 480, right: 510, ids: ['p8', 'p85'] },
    ]);
  });

  it('joins stretches that touch into one group of every box in them: points at 100, 110 and 120 s at 2.5 px/s', () => {
    const boxes = [pointBox('A', 100, 2.5), pointBox('B', 110, 2.5), pointBox('C', 120, 2.5)];

    expect(overlapGroups(boxes)).toEqual([{ left: 245, right: 305, ids: ['A', 'B', 'C'] }]);
  });

  it('makes one group of 4 from QA gpio’s cluster, where the stretches hold 2 or 3 boxes', () => {
    const boxes = qaGpioCluster();
    expect(overlapStretches(boxes).map((s) => s.ids.length)).toEqual([2, 3, 2, 3, 2]);

    expect(overlapGroups(boxes)).toEqual([
      { left: 12.75, right: 80, ids: ['p5', 's51', 'p20', 's201'] },
    ]);
  });

  it('keeps groups apart across the gap between stripes, a box in both: points at 100, 120 and 140 s at 2.5 px/s', () => {
    const boxes = [pointBox('A', 100, 2.5), pointBox('B', 120, 2.5), pointBox('C', 140, 2.5)];

    expect(overlapGroups(boxes)).toEqual([
      { left: 270, right: 280, ids: ['A', 'B'] },
      { left: 320, right: 330, ids: ['B', 'C'] },
    ]);
  });

  it('puts a group in time order, not in the order its boxes first appear left to right', () => {
    // At 60 px/s the 8.4 s point's box starts at 474, left of the bar from
    // 8.2 s (drawn 56 px from 492), so the bar first appears after it.
    const boxes = [pointBox('W', 7.9, 60), pointBox('X', 8.4, 60), spanBox('Z', 8.2, 492, 548)];
    expect(overlapStretches(boxes).map((s) => s.ids)).toEqual([
      ['W', 'X'],
      ['W', 'Z', 'X'],
      ['Z', 'X'],
    ]);

    expect(overlapGroups(boxes)).toEqual([{ left: 474, right: 534, ids: ['W', 'Z', 'X'] }]);
  });

  it('keeps boxes at the same time in the order they were given', () => {
    // b and a at 11 s share [630, 690]; c at 11.5 s overlaps both.
    const boxes = [pointBox('b', 11, 60), pointBox('a', 11, 60), pointBox('c', 11.5, 60)];

    expect(overlapGroups(boxes)).toEqual([{ left: 630, right: 690, ids: ['b', 'a', 'c'] }]);
  });

  it('keeps a tie in time in the order given when the tied boxes first appear in different stretches', () => {
    // At 60 px/s: Q at 10.6 s [606, 666]; P at 11 s [630, 690]; a bar S from
    // 11 s drawn 56 px [660, 716], given first. P first appears left of S.
    const boxes = [spanBox('S', 11, 660, 716), pointBox('P', 11, 60), pointBox('Q', 10.6, 60)];

    expect(overlapGroups(boxes)).toEqual([{ left: 630, right: 690, ids: ['Q', 'S', 'P'] }]);
  });

  // Event ids are unique; two boxes with one id would make a group of one.
  it('throws for a lane holding one id twice, rather than count the two boxes as one', () => {
    const boxes = [pointBox('x', 8, 60), pointBox('x', 8.5, 60), pointBox('y', 8.2, 60)];

    expect(() => overlapGroups(boxes)).toThrow('Box x is on the lane twice');
  });

  it('leaves out a box whose extent covers nothing', () => {
    const boxes = [
      pointBox('p8', 8, 60),
      { id: 'bad', kind: 'point' as const, time: 8.2, left: NaN, right: NaN },
      pointBox('p85', 8.5, 60),
    ];

    expect(overlapGroups(boxes)).toEqual([{ left: 480, right: 510, ids: ['p8', 'p85'] }]);
  });

  it('gives no groups where no boxes overlap', () => {
    expect(overlapGroups([pointBox('a', 6, 60), pointBox('b', 8.5, 60)])).toEqual([]);
    expect(overlapGroups([])).toEqual([]);
  });

  it.each([
    [
      'the joined chain',
      [pointBox('A', 100, 2.5), pointBox('B', 110, 2.5), pointBox('C', 120, 2.5)],
    ],
    [
      'the chain with gaps',
      [pointBox('A', 100, 2.5), pointBox('B', 120, 2.5), pointBox('C', 140, 2.5)],
    ],
    ['QA gpio’s cluster', qaGpioCluster()],
  ])('spans exactly the stripes drawn, so the control centres on a stripe: %s', (_name, boxes) => {
    const stripes = overlapStripes(overlapStretches(boxes));

    expect(overlapGroups(boxes).map(({ left, right }) => ({ left, right }))).toEqual(stripes);
  });

  it('makes one group of a thousand boxes whose stretches all touch (a size check, not a timing one)', () => {
    // 10 s apart at 2.5 px/s: each box overlaps the next two, so no gap.
    const boxes = Array.from({ length: 1000 }, (_, i) => pointBox(`p${i}`, i * 10, 2.5));

    const groups = overlapGroups(boxes);

    expect(groups).toHaveLength(1);
    expect(groups[0]!.ids).toEqual(boxes.map((b) => b.id));
  });
});

describe('groupAt', () => {
  const groups = overlapGroups([
    pointBox('A', 100, 2.5),
    pointBox('B', 120, 2.5),
    pointBox('C', 140, 2.5),
  ]);

  it.each([
    [270, ['A', 'B']],
    [279.9, ['A', 'B']],
    [320, ['B', 'C']],
    [329.9, ['B', 'C']],
  ])('gives the group under x %s, its left included', (x, ids) => {
    expect(groupAt(groups, x)?.ids).toEqual(ids);
  });

  it.each([
    ['its right end', 280],
    ['the gap between groups', 300],
    ['just left of the first group', 269.9],
    ['far past the last', 10_000],
    ['NaN', NaN],
  ])('gives null at %s', (_name, x) => {
    expect(groupAt(groups, x)).toBeNull();
  });

  it('gives the whole group anywhere along a stripe whose stretches hold different boxes', () => {
    const joined = overlapGroups([
      pointBox('A', 100, 2.5),
      pointBox('B', 110, 2.5),
      pointBox('C', 120, 2.5),
    ]);

    for (const x of [245, 275, 304.9]) expect(groupAt(joined, x)?.ids).toEqual(['A', 'B', 'C']);
  });

  it('gives null on a lane with no groups', () => {
    expect(groupAt([], 100)).toBeNull();
  });
});
