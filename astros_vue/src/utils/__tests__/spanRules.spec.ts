import { describe, it, expect } from 'vitest';
import {
  clampPointTime,
  clampSpanEdge,
  clampSpanMove,
  defaultSpanEnd,
  findCopyConflict,
  findOverlap,
  isSpanEvent,
  snapToGrid,
  SPAN_EDGE_ZONE_PX,
  spanDragMode,
  spanEdgeMinLengthS,
  SpanFieldError,
  spanHintRange,
  storedLengthS,
  validateSpan,
  type SpanFields,
  type SpanKind,
  type TimedEvent,
} from '@/utils/spanRules';
import { SPAN_HANDLE_WIDTH } from '@/utils/spanBarLayout';

function point(id: string, time: number): TimedEvent {
  return { id, time, endTime: null };
}

function span(id: string, time: number, endTime: number): TimedEvent {
  return { id, time, endTime };
}

describe('findOverlap', () => {
  const blocker = span('s', 10, 20);

  describe('a point against a span', () => {
    it.each([
      ['on its start', 10, 's'],
      ['inside it', 15, 's'],
      ['one step before its end', 19.9, 's'],
      ['on its end', 20, null],
      ['one step before its start', 9.9, null],
    ])('a point %s (%f s) collides with %s', (_where, time, expected) => {
      expect(findOverlap([blocker], time, null)?.id ?? null).toBe(expected);
    });
  });

  describe('a span against a span', () => {
    it.each([
      ['touching its end', 20, 25, null],
      ['touching its start', 5, 10, null],
      ['one step into its start', 5, 10.1, 's'],
      ['one step into its end', 19.9, 25, 's'],
      ['covering it whole', 5, 25, 's'],
      ['inside it', 12, 13, 's'],
    ])('a span %s [%f, %f) collides with %s', (_where, time, endTime, expected) => {
      expect(findOverlap([blocker], time, endTime)?.id ?? null).toBe(expected);
    });
  });

  describe('a span against a point', () => {
    const p = point('p', 12);

    it.each([
      ['holding it', 10, 15, 'p'],
      ['starting on it', 12, 15, 'p'],
      ['ending on it', 10, 12, null],
      ['ending one step before it', 10, 11.9, null],
    ])('a span %s [%f, %f) collides with %s', (_where, time, endTime, expected) => {
      expect(findOverlap([p], time, endTime)?.id ?? null).toBe(expected);
    });
  });

  it('a point never collides with another point, even at the same time', () => {
    expect(findOverlap([point('p', 10)], 10, null)).toBeNull();
  });

  it('ignoreId lets an edited span keep its own place', () => {
    expect(findOverlap([blocker], 10, 20, 's')).toBeNull();
    expect(findOverlap([blocker], 10, 20, 'other')?.id).toBe('s');
  });

  it('returns the earliest collision whatever the array order', () => {
    expect(findOverlap([span('late', 30, 40), point('early', 12)], 10, 35)?.id).toBe('early');
    expect(findOverlap([point('early', 12), span('late', 30, 40)], 10, 35)?.id).toBe('early');
  });

  it('judges times on the 0.1 s grid, so float error never moves a point inside a span', () => {
    // 0.1 + 0.2 is 0.30000000000000004: a raw compare puts 0.3 inside the span
    expect(findOverlap([span('s', 0, 0.1 + 0.2)], 0.3, null)).toBeNull();
  });

  it('treats an event that omits endTime as a point, as the API saves it', () => {
    const legacy = { id: 'p', time: 12 } as unknown as TimedEvent;
    expect(findOverlap([legacy], 10, 15)?.id).toBe('p');
    expect(findOverlap([legacy], 12, null)).toBeNull();
    // and a candidate passed without an endTime is a point too
    expect(findOverlap([span('s', 10, 20)], 15, undefined as unknown as null)?.id).toBe('s');
  });

  it('does not skip an event that has no id when ignoreId is omitted', () => {
    const noId = { time: 15, endTime: null } as unknown as TimedEvent;
    expect(findOverlap([noId], 10, 20)).toBe(noId);
  });

  it('finds nothing on an empty channel', () => {
    expect(findOverlap([], 10, 20)).toBeNull();
  });
});

// T-049: findOverlap's rules, and a copied point may not land on a point.
describe('findCopyConflict', () => {
  const blocker = span('s', 10, 20);

  it.each([
    ['on a span’s start', 10, 's'],
    ['inside a span', 15, 's'],
    ['on a span’s end', 20, null],
    ['clear of the span', 5, null],
  ])('a point %s (%f s) conflicts with %s', (_where, time, expected) => {
    expect(findCopyConflict([blocker], time, null)?.id ?? null).toBe(expected);
  });

  it.each([
    ['over another span', 15, 25, 's'],
    ['touching a span’s end', 20, 25, null],
    ['touching a span’s start', 5, 10, null],
  ])('a span %s [%f, %f) conflicts with %s', (_where, time, endTime, expected) => {
    expect(findCopyConflict([blocker], time, endTime)?.id ?? null).toBe(expected);
  });

  it.each([
    ['over a point', 10, 15, 'p'],
    ['starting on a point', 12, 15, 'p'],
    ['ending on a point', 10, 12, null],
  ])('a span %s [%f, %f) conflicts with %s', (_where, time, endTime, expected) => {
    expect(findCopyConflict([point('p', 12)], time, endTime)?.id ?? null).toBe(expected);
  });

  it.each([
    ['at the same time as', 12, 12, 'p'],
    ['off the grid but at the same stored time as', 12.04, 12, 'p'],
    ['at the same stored time as an off-the-grid', 12, 12.04, 'p'],
    ['at the next stored time to an off-the-grid', 12, 12.06, null],
    ['0.1 s before', 11.9, 12, null],
    ['0.1 s after', 12.1, 12, null],
  ])('a point %s point (%f s, %f s) conflicts with %s', (_where, time, there, expected) => {
    expect(findCopyConflict([point('p', there)], time, null)?.id ?? null).toBe(expected);
  });

  it('reads a missing endTime as a point', () => {
    const old = { id: 'old', time: 12 } as TimedEvent;
    expect(findCopyConflict([old], 12, null)?.id).toBe('old');
  });

  it('gives the earliest of several conflicts', () => {
    const lane = [point('late', 18), point('early', 12), span('s', 30, 40)];
    expect(findCopyConflict(lane, 10, 35)?.id).toBe('early');
    // a span over the point starts first
    expect(findCopyConflict([point('p', 15), blocker], 15, null)?.id).toBe('s');
  });

  it('is null on an empty lane', () => {
    expect(findCopyConflict([], 10, null)).toBeNull();
    expect(findCopyConflict([], 10, 15)).toBeNull();
  });
});

describe('clampPointTime', () => {
  // the dragged point 'p' sits at 25 s, between span A and span B
  const events = [span('a', 10, 20), point('p', 25), span('b', 30, 40)];

  it.each([
    ['moves freely between spans', 25, 28, 28],
    ['coming from the left, stops one step before a span start', 25, 35, 29.9],
    ['cannot jump over a span in one move', 25, 45, 29.9],
    ['coming from the right, stops at a span end', 25, 15, 20],
    ['cannot jump back over a span in one move', 25, 5, 20],
    ['stays on a span end when pushed into the span', 20, 19, 20],
  ])('%s (%f → %f s gives %f)', (_case, fromTime, toTime, expected) => {
    expect(clampPointTime(events, 'p', fromTime, toTime)).toBe(expected);
  });

  it.each([
    ['0', 5, -3, 0],
    ['600', 595, 610, 600],
  ])('stops at %s s', (_bound, fromTime, toTime, expected) => {
    expect(clampPointTime([point('p', fromTime)], 'p', fromTime, toTime)).toBe(expected);
  });

  describe('with two spans on each side', () => {
    const near = [
      span('a1', 15, 20),
      span('a2', 2, 5),
      point('p', 25),
      span('b1', 30, 35),
      span('b2', 40, 45),
    ];

    it.each([
      ['in one array order', near],
      ['in the other', [...near].reverse()],
    ])('stops at the nearest span on each side, %s', (_order, events) => {
      expect(clampPointTime(events, 'p', 25, 0)).toBe(20);
      expect(clampPointTime(events, 'p', 25, 60)).toBe(29.9);
    });
  });

  it('is not blocked by an event that omits endTime, which is a point', () => {
    const legacy = { id: 'q', time: 22 } as unknown as TimedEvent;
    expect(clampPointTime([legacy, point('p', 25)], 'p', 25, 21)).toBe(21);
  });

  it('throws when eventId names a span, which would let the point through it', () => {
    expect(() => clampPointTime(events, 'a', 25, 5)).toThrow(/'a' is a span/);
  });

  it('throws when any event with that id is a span, even after a point with the same id', () => {
    expect(() => clampPointTime([point('p', 25), span('p', 30, 40)], 'p', 25, 50)).toThrow(
      /'p' is a span/,
    );
  });

  it('allows an eventId that is not in events, since the place comes from fromTime', () => {
    expect(clampPointTime([span('a', 10, 20)], 'new', 25, 5)).toBe(20);
  });

  it('throws when toTime is NaN, rather than snap back to fromTime', () => {
    expect(() => clampPointTime(events, 'p', 25, NaN)).toThrow(/clampPointTime: toTime/);
  });

  it.each([
    ['+Infinity', Infinity, 600],
    ['-Infinity', -Infinity, 20],
  ])('stops at the boundary for a toTime of %s', (_case, toTime, expected) => {
    expect(clampPointTime([span('a', 10, 20)], 'p', 25, toTime)).toBe(expected);
  });

  it('throws when fromTime is not a number', () => {
    expect(() => clampPointTime(events, 'p', NaN, 28)).toThrow(/clampPointTime: fromTime/);
  });

  it('is not blocked by other points', () => {
    expect(clampPointTime([point('p', 25), point('q', 27)], 'p', 25, 28)).toBe(28);
  });

  it('returns a time on the 0.1 s grid', () => {
    expect(clampPointTime(events, 'p', 25, 27.04)).toBe(27);
  });

  it('judges a float-error span start on the grid', () => {
    // the span starts at 0.30000000000000004: one step before it is 0.2
    expect(clampPointTime([span('s', 0.1 + 0.2, 1)], 'p', 0.1, 0.9)).toBe(0.2);
  });

  it('is not blocked by a span it already sits inside, so a conflict can be dragged apart', () => {
    // a hand edit put 'p' inside span A; B still blocks it
    expect(clampPointTime(events, 'p', 15, 25)).toBe(25);
    expect(clampPointTime(events, 'p', 15, 35)).toBe(29.9);
    // leftward inside A: A would stop it at its end (20) if it blocked
    expect(clampPointTime(events, 'p', 15, 12)).toBe(12);
    // on span B's start is inside it too
    expect(clampPointTime(events, 'p', 30, 31)).toBe(31);
  });
});

describe('clampSpanMove', () => {
  // the dragged span 's' covers [20, 25): 5 s long
  const withPoints = [point('q', 12), span('s', 20, 25), point('p', 30)];
  const withSpans = [span('a', 5, 10), span('s', 20, 25), span('b', 40, 50)];

  it.each([
    ['moves freely, keeping its length', 20, 23, 23, withPoints],
    ['moving right, its end lands exactly on a point', 20, 28, 25, withPoints],
    ['moving right, it cannot jump over a point', 20, 60, 25, withPoints],
    ['moving right, its end touches the next span', 20, 38, 35, withSpans],
    ['moving left, its start stops one step after a point', 20, 10, 12.1, withPoints],
    ['moving left, it cannot jump back over a point', 20, 0, 12.1, withPoints],
    ['moving left, its start touches the previous span', 20, 7, 10, withSpans],
    ['with its end on a point, it cannot move right', 25, 26, 25, withPoints],
  ])('%s (%f → %f s gives %f)', (_case, fromStart, toStart, expected, events) => {
    expect(clampSpanMove(events, 's', fromStart, toStart, 5)).toBe(expected);
  });

  it.each([
    ['0', -5, 0],
    ['600 with its end', 598, 595],
  ])('stops at %s', (_bound, toStart, expected) => {
    expect(clampSpanMove([span('s', 20, 25)], 's', 20, toStart, 5)).toBe(expected);
  });

  describe('with two events on each side', () => {
    const near = [
      point('q1', 14),
      point('q2', 8),
      span('s', 20, 25),
      point('p1', 28),
      point('p2', 33),
    ];

    it.each([
      ['in one array order', near],
      ['in the other', [...near].reverse()],
    ])('stops at the nearest event on each side, %s', (_order, events) => {
      expect(clampSpanMove(events, 's', 20, 0, 5)).toBe(14.1);
      expect(clampSpanMove(events, 's', 20, 60, 5)).toBe(23);
    });
  });

  it('throws when spanId names a point, which it would otherwise let the span cover', () => {
    expect(() => clampSpanMove(withPoints, 'p', 20, 28, 5)).toThrow(/'p' is a point/);
  });

  it('leaves room for the stored length of an off-grid span', () => {
    // e1 is stored as 6.2 → 7.0 and e2 from 8.2. The caller passes the grid
    // end minus the grid start (0.8) and writes the end as start + 0.8 = 8.2,
    // on e2's start; start + the raw 0.85 would be saved as 8.3, inside e2.
    const events = [span('e1', 6.15, 7.0), span('e2', 8.22, 8.44)];
    expect(clampSpanMove(events, 'e1', 6.15, 1000, 7.0 - 6.2)).toBe(7.4);
  });

  it('is not blocked by its own stored place when fromStart is the drag origin', () => {
    // the store already holds the span at 30 while the drag started at 20
    expect(clampSpanMove([span('s', 30, 35)], 's', 20, 32, 5)).toBe(32);
  });

  it('throws when toStart is NaN, rather than snap back to fromStart', () => {
    expect(() => clampSpanMove(withPoints, 's', 20, NaN, 5)).toThrow(/clampSpanMove: toStart/);
  });

  it.each([
    ['+Infinity', Infinity, 595],
    ['-Infinity', -Infinity, 2.1],
  ])('stops at the boundary for a toStart of %s', (_case, toStart, expected) => {
    expect(clampSpanMove([point('q', 2)], 's', 20, toStart, 5)).toBe(expected);
  });

  it.each([
    ['fromStart is not a number', NaN, 5, /clampSpanMove: fromStart/],
    ['length is not a number', 20, NaN, /clampSpanMove: length/],
    ['length is under one step (a reversed span)', 20, -5, /clampSpanMove: length/],
    ['length rounds to 0 steps', 20, 0.04, /clampSpanMove: length/],
  ])('throws when %s', (_case, fromStart, length, message) => {
    expect(() => clampSpanMove(withPoints, 's', fromStart, 23, length)).toThrow(message);
  });

  it('stays put when the span is longer than the timeline (stored before T-009)', () => {
    expect(clampSpanMove([span('s', 0, 700)], 's', 0, 5, 700)).toBe(0);
  });

  it('returns a start on the 0.1 s grid', () => {
    expect(clampSpanMove(withPoints, 's', 20, 23.04, 5)).toBe(23);
  });

  it('judges a float-error length on the grid', () => {
    // 0.30000000000000004 s long; its end lands on the point at 1 s
    expect(clampSpanMove([point('p', 1)], 's', 0, 0.9, 0.1 + 0.2)).toBe(0.7);
  });

  it('is not blocked by an event it already overlaps, so a conflict can be dragged apart', () => {
    // a hand edit put point 'x' inside the span; the point at 30 still blocks
    const events = [point('x', 22), span('s', 20, 25), point('p', 30)];
    expect(clampSpanMove(events, 's', 20, 28, 5)).toBe(25);
  });
});

describe('clampSpanEdge', () => {
  // the dragged span 's' covers [20, 25)
  const withPoints = [point('q', 12), span('s', 20, 25), point('p', 30)];
  const withSpans = [span('a', 5, 10), span('s', 20, 25), span('b', 40, 50)];

  it.each([
    ['its end moves freely', 'end', 27, 27, withPoints],
    ['its end lands exactly on a point', 'end', 33, 30, withPoints],
    ['its end cannot jump over a point', 'end', 45, 30, withPoints],
    ['its end touches the next span', 'end', 45, 40, withSpans],
    ['its start moves freely', 'start', 22, 22, withPoints],
    ['its start stops one step after a point', 'start', 10, 12.1, withPoints],
    ['its start touches the previous span', 'start', 7, 10, withSpans],
  ] as const)('%s (%s edge → %f s gives %f)', (_case, edge, toTime, expected, events) => {
    expect(clampSpanEdge([...events], 's', edge, toTime, 0.5)).toBe(expected);
  });

  it.each([
    ['its start at 0', 'start', -2, 0],
    ['its end at 600', 'end', 610, 600],
  ] as const)('stops %s', (_case, edge, toTime, expected) => {
    expect(clampSpanEdge([span('s', 20, 25)], 's', edge, toTime, 0.5)).toBe(expected);
  });

  it.each([
    ['its end', 'end', 18, 1, 21],
    ['its start', 'start', 24.8, 1, 24],
    ['its end, at least one step for a GPIO floor of 0.02 s', 'end', 20, 0.02, 20.1],
    ['its end, rounding 0.25 s up to 0.3 s', 'end', 20, 0.25, 20.3],
    ['its end, rounding 0.21 s up (not to the nearest step) to 0.3 s', 'end', 20, 0.21, 20.3],
    ['its end, at least one step even for a minLengthS of 0', 'end', 20, 0, 20.1],
    ['its end, judging a float-error 0.3 s as 0.3 s', 'end', 20, 0.1 + 0.2, 20.3],
  ] as const)(
    'keeps the span at least minLengthS long when dragging %s',
    (_case, edge, toTime, minLengthS, expected) => {
      expect(clampSpanEdge([span('s', 20, 25)], 's', edge, toTime, minLengthS)).toBe(expected);
    },
  );

  describe('with two events on each side', () => {
    const near = [
      point('q1', 14),
      point('q2', 8),
      span('s', 20, 25),
      point('p1', 28),
      point('p2', 33),
    ];

    it.each([
      ['in one array order', near],
      ['in the other', [...near].reverse()],
    ])('stops at the nearest event on each side, %s', (_order, events) => {
      expect(clampSpanEdge(events, 's', 'start', 0, 0.5)).toBe(14.1);
      expect(clampSpanEdge(events, 's', 'end', 60, 0.5)).toBe(28);
    });
  });

  it('is not blocked by an event it already overlaps, so a conflict can be dragged apart', () => {
    // a hand edit put point 'x' inside the span; the point at 30 still blocks
    const events = [point('x', 22), span('s', 20, 25), point('p', 30)];
    expect(clampSpanEdge(events, 's', 'end', 35, 0.5)).toBe(30);
    expect(clampSpanEdge(events, 's', 'start', 23, 0.5)).toBe(23);
    // span 'o' overlaps the span's start: if it blocked, the start would stop at its end (21)
    expect(clampSpanEdge([span('o', 18, 21), span('s', 20, 25)], 's', 'start', 19, 0.5)).toBe(19);
  });

  it.each([
    ['not a number', NaN],
    ['missing (a hand-edited span with no gap)', undefined],
  ])('never shrinks the span when minLengthS is %s, but lets it grow', (_case, minLengthS) => {
    const events = [span('s', 20, 25)];
    expect(clampSpanEdge(events, 's', 'end', 10, minLengthS as number)).toBe(25);
    expect(clampSpanEdge(events, 's', 'start', 24, minLengthS as number)).toBe(20);
    expect(clampSpanEdge(events, 's', 'end', 27, minLengthS as number)).toBe(27);
  });

  it('returns a time on the 0.1 s grid', () => {
    expect(clampSpanEdge(withPoints, 's', 'end', 27.04, 0.5)).toBe(27);
  });

  describe('a span already shorter than minLengthS (stored before its gaps changed)', () => {
    // 0.5 s long against a 1 s minimum, with a point 0.3 s away on each side
    const events = [point('q', 19.7), span('s', 20, 20.5), point('p', 20.8)];

    it.each([
      ['its end grows up to the next point', 'end', 22, 20.8],
      ['its end does not shrink', 'end', 20.2, 20.5],
      ['its start grows back to one step after the previous point', 'start', 18, 19.8],
      ['its start does not shrink', 'start', 20.3, 20],
    ] as const)('%s (%s edge → %f s gives %f)', (_case, edge, toTime, expected) => {
      expect(clampSpanEdge(events, 's', edge, toTime, 1)).toBe(expected);
    });
  });

  it.each(['end', 'start'] as const)('throws when toTime is NaN (%s edge)', (edge) => {
    expect(() => clampSpanEdge(withPoints, 's', edge, NaN, 0.5)).toThrow(/clampSpanEdge: toTime/);
  });

  it.each([
    ['end', Infinity, 600],
    ['start', -Infinity, 2.1],
  ] as const)(
    'stops at the boundary for an infinite toTime (%s edge)',
    (edge, toTime, expected) => {
      expect(clampSpanEdge([point('q', 2), span('s', 20, 25)], 's', edge, toTime, 0.5)).toBe(
        expected,
      );
    },
  );

  it('throws, naming the span, when its own time is not a number', () => {
    expect(() => clampSpanEdge([span('s', NaN, 25)], 's', 'end', 27, 0.5)).toThrow(
      /'s' has a time/,
    );
  });

  it('stays put when its shortest length does not fit (stored before T-009)', () => {
    expect(clampSpanEdge([span('s', 610, 620)], 's', 'end', 700, 1)).toBe(620);
    expect(clampSpanEdge([span('s', -5, -1)], 's', 'start', 3, 1)).toBe(-5);
  });

  it('throws for an edge that is neither start nor end', () => {
    expect(() => clampSpanEdge(withPoints, 's', 'middle' as 'end', 27, 0.5)).toThrow(/middle/);
  });

  it('throws for a stored span whose end is not after its start', () => {
    expect(() => clampSpanEdge([span('s', 20, 15)], 's', 'end', 27, 0.5)).toThrow(
      /doesn't end after/,
    );
  });

  it('throws when spanId is not a span in events', () => {
    expect(() => clampSpanEdge(withPoints, 'missing', 'end', 27, 0.5)).toThrow(/no span 'missing'/);
    expect(() => clampSpanEdge(withPoints, 'p', 'end', 27, 0.5)).toThrow(/no span 'p'/);
  });
});

describe('defaultSpanEnd', () => {
  it.each([
    ['5 s on an empty channel', [], 10, 15],
    ['5 s from the timeline start', [], 0, 5],
    ['cut short at the next point', [point('p', 12)], 10, 12],
    ['cut short at the next span start', [span('b', 13, 20)], 10, 13],
    ['cut short at 600', [], 597, 600],
    ['not cut by events behind the start', [point('p', 8), span('a', 2, 9)], 10, 15],
    ['5 s when the start is on a span end, since spans may touch', [span('a', 5, 10)], 10, 15],
    ['5 s from a start rounded to the grid', [], 10.04, 15],
    ['5 s from a float-error start', [], 0.1 + 0.2, 5.3],
  ])('%s', (_case, events, start, expected) => {
    expect(defaultSpanEnd(events, start, 0.1)).toBe(expected);
  });

  it.each([
    ['inside a span', [span('a', 5, 15)], 10],
    ['on a span start', [span('a', 10, 20)], 10],
    ['on a point', [point('p', 10)], 10],
    ['at 600', [], 600],
    ['past 600', [], 600.1],
    ['before 0', [], -1],
    ['one step before 0', [], -0.1],
  ])('is null for a start %s', (_case, events, start) => {
    expect(defaultSpanEnd(events, start, 0.1)).toBeNull();
  });

  it.each([
    ['in one array order', [point('far', 14), point('near', 12)]],
    ['in the other', [point('near', 12), point('far', 14)]],
  ])('is cut at the nearest next event, %s', (_order, events) => {
    expect(defaultSpanEnd(events, 10, 0.1)).toBe(12);
  });

  it('ignoreId skips the event being switched to Random, which sits on the start', () => {
    const events = [point('p', 10), point('next', 13)];
    expect(defaultSpanEnd(events, 10, 0.1, 'p')).toBe(13);
    expect(defaultSpanEnd(events, 10, 0.1)).toBeNull();
  });

  it.each([
    ['NaN', NaN],
    ['-Infinity', -Infinity],
    ['an emptied input', ''],
    ['null', null],
  ])('is null when minLengthS is %s, since no length can be judged', (_case, minLengthS) => {
    expect(defaultSpanEnd([], 10, minLengthS as number)).toBeNull();
  });

  it('is cut at an event that has no id when ignoreId is omitted', () => {
    const noId = { time: 12, endTime: null } as unknown as TimedEvent;
    expect(defaultSpanEnd([noId], 10, 0.1)).toBe(12);
  });

  it('is null when the next event leaves less than minLengthS, rounded up to the grid', () => {
    // 0.25 s needs 0.3 s; 0.2 s fits exactly
    expect(defaultSpanEnd([point('p', 10.2)], 10, 0.25)).toBeNull();
    expect(defaultSpanEnd([point('p', 10.2)], 10, 0.2)).toBe(10.2);
  });
});

describe('validateSpan', () => {
  const E = SpanFieldError;
  const GPIO: SpanFields = { start: 10, end: 15, minGapS: 0.05, maxGapS: 0.4 };
  const SERVO: SpanFields = {
    start: 10,
    end: 15,
    minGapS: 0.4,
    maxGapS: 2,
    minPos: 20,
    maxPos: 100,
    minMove: 15,
    maxMove: 60,
    minSpeed: 0,
    maxSpeed: 0,
  };

  function check(kind: SpanKind, changes: Partial<SpanFields>, events: TimedEvent[] = []) {
    const base = kind === 'gpio' ? GPIO : SERVO;
    return validateSpan({ ...base, ...changes }, kind, events);
  }

  it.each(['gpio', 'servo'] as const)('accepts a valid %s span', (kind) => {
    expect(check(kind, {})).toEqual([]);
  });

  describe('start and end', () => {
    it.each<[string, Partial<SpanFields>, SpanFieldError[]]>([
      ['a start at 0', { start: 0, end: 5 }, []],
      ['a start below 0', { start: -0.1, end: 5 }, [E.StartOutOfRange]],
      ['an end at 600', { start: 595, end: 600 }, []],
      ['an end past 600', { start: 595, end: 600.1 }, [E.EndOutOfRange]],
      [
        'a start and end past 600',
        { start: 600.1, end: 600.2, maxGapS: 0.1 },
        [E.StartOutOfRange, E.EndOutOfRange],
      ],
      ['a start and end below 0', { start: -2, end: -1 }, [E.StartOutOfRange, E.EndOutOfRange]],
      ['an end one step after the start', { start: 10, end: 10.1, maxGapS: 0.1 }, []],
      ['an end on the start', { start: 10, end: 10 }, [E.EndNotAfterStart]],
      ['an end before the start', { start: 10, end: 9 }, [E.EndNotAfterStart]],
      ['an end below 0', { start: 0, end: -1 }, [E.EndNotAfterStart, E.EndOutOfRange]],
      [
        'a float-error start one step before the end',
        { start: 0.1 + 0.2, end: 0.4, minGapS: 0.1, maxGapS: 0.1 },
        [],
      ],
      ['a start that is not a number', { start: NaN }, [E.StartOutOfRange]],
      ['an end that is not a number', { end: NaN }, [E.EndOutOfRange]],
      ['an emptied start input', { start: '' as unknown as number }, [E.StartOutOfRange]],
      ['an emptied end input', { end: '' as unknown as number }, [E.EndOutOfRange]],
    ])('%s', (_case, changes, expected) => {
      expect(check('gpio', changes)).toEqual(expected);
    });
  });

  describe('gaps and length', () => {
    it.each<[string, SpanKind, Partial<SpanFields>, SpanFieldError[]]>([
      ['a span exactly the min gap long', 'gpio', { end: 10.5, minGapS: 0.5, maxGapS: 0.5 }, []],
      [
        'a span shorter than the min gap, so shorter than the max gap too',
        'gpio',
        { end: 10.5, minGapS: 0.51, maxGapS: 1 },
        [E.SpanShorterThanMinGap, E.MaxGapLongerThanSpan],
      ],
      ['a GPIO min gap at its 0.02 s floor', 'gpio', { minGapS: 0.02 }, []],
      ['a GPIO min gap below its floor', 'gpio', { minGapS: 0.01 }, [E.MinGapBelowFloor]],
      ['a servo min gap at its 0.1 s floor', 'servo', { minGapS: 0.1 }, []],
      ['a servo min gap below its floor', 'servo', { minGapS: 0.09 }, [E.MinGapBelowFloor]],
      ['a float-error servo min gap judged as 0.1 s', 'servo', { minGapS: 0.3 - 0.2 }, []],
      ['a max gap equal to the min gap', 'gpio', { minGapS: 0.3, maxGapS: 0.3 }, []],
      [
        'a max gap below the min gap',
        'gpio',
        { minGapS: 0.3, maxGapS: 0.29 },
        [E.MaxGapBelowMinGap],
      ],
      [
        'a float-error min gap judged equal to the max gap',
        'gpio',
        { minGapS: 0.1 + 0.2, maxGapS: 0.3 },
        [],
      ],
      ['a min gap that is not a number', 'gpio', { minGapS: NaN }, [E.MinGapBelowFloor]],
      [
        'an emptied min gap input',
        'gpio',
        { minGapS: '' as unknown as number },
        [E.MinGapBelowFloor],
      ],
      ['a max gap that is not a number', 'gpio', { maxGapS: NaN }, [E.MaxGapBelowMinGap]],
      [
        'both gaps not numbers',
        'gpio',
        { minGapS: NaN, maxGapS: NaN },
        [E.MinGapBelowFloor, E.MaxGapBelowMinGap],
      ],
      [
        'a float-error max gap judged equal to the min gap',
        'gpio',
        { minGapS: 0.1, maxGapS: 0.3 - 0.2 },
        [],
      ],
    ])('%s', (_case, kind, changes, expected) => {
      expect(check(kind, changes)).toEqual(expected);
    });

    it('leaves the length to END_NOT_AFTER_START when the end is not after the start', () => {
      expect(check('gpio', { start: 10, end: 10, minGapS: 0.5, maxGapS: 1 })).toEqual([
        E.EndNotAfterStart,
      ]);
    });
  });

  describe('servo positions, moves and speed', () => {
    it.each<[string, Partial<SpanFields>, SpanFieldError[]]>([
      ['positions 0 to 100', { minPos: 0, maxPos: 100 }, []],
      ['a min position below 0', { minPos: -1 }, [E.PositionRangeInvalid]],
      ['a max position past 100', { maxPos: 101 }, [E.PositionRangeInvalid]],
      ['equal positions', { minPos: 50, maxPos: 50 }, [E.PositionRangeInvalid]],
      ['a fractional position', { minPos: 20.5 }, [E.PositionRangeInvalid]],
      ['a fractional max position', { maxPos: 99.5 }, [E.PositionRangeInvalid]],
      [
        'positions entered the wrong way round',
        { minPos: 60, maxPos: 40 },
        [E.PositionRangeInvalid],
      ],
      ['a missing position', { minPos: undefined }, [E.PositionRangeInvalid]],
      ['a min move past half the range', { minMove: 41 }, []],
      ['a min move of the whole range', { minMove: 80, maxMove: null }, []],
      ['a min move past the range', { minMove: 81, maxMove: null }, [E.MinMoveInvalid]],
      ['a min move of 1', { minMove: 1 }, []],
      ['a min move of 0', { minMove: 0 }, [E.MinMoveInvalid]],
      ['a fractional min move', { minMove: 1.5 }, [E.MinMoveInvalid]],
      ['a min move that is not a number', { minMove: NaN }, [E.MinMoveInvalid]],
      [
        'a min move of the whole range, on an odd range',
        { maxPos: 45, minMove: 25, maxMove: null },
        [],
      ],
      [
        'a min move past an odd range',
        { maxPos: 45, minMove: 26, maxMove: null },
        [E.MinMoveInvalid],
      ],
      ['a blank max move', { maxMove: null }, []],
      ['a missing max move', { maxMove: undefined }, []],
      ['a max move equal to the min move', { maxMove: 15 }, []],
      ['a max move below the min move', { maxMove: 14 }, [E.MaxMoveInvalid]],
      ['a max move of the whole range', { maxMove: 80 }, []],
      ['a max move past the range', { maxMove: 81 }, [E.MaxMoveInvalid]],
      ['a fractional max move', { maxMove: 60.5 }, [E.MaxMoveInvalid]],
      ['a max move that is not a number', { maxMove: NaN }, [E.MaxMoveInvalid]],
      // T-022 turns an emptied input into null; '' itself is refused
      ['an emptied max move input', { maxMove: '' as unknown as number }, [E.MaxMoveInvalid]],
      ['speed 0 and 0 (unlimited)', { minSpeed: 0, maxSpeed: 0 }, []],
      ['speed 1 and 1', { minSpeed: 1, maxSpeed: 1 }, []],
      ['speed 20 and 60', { minSpeed: 20, maxSpeed: 60 }, []],
      ['speed 1 and 255', { minSpeed: 1, maxSpeed: 255 }, []],
      ['speed 255 and 255', { minSpeed: 255, maxSpeed: 255 }, []],
      ['speed 0 and 50', { minSpeed: 0, maxSpeed: 50 }, [E.SpeedRangeInvalid]],
      ['speed 50 and 0', { minSpeed: 50, maxSpeed: 0 }, [E.SpeedRangeInvalid]],
      ['speed 60 and 20', { minSpeed: 60, maxSpeed: 20 }, [E.SpeedRangeInvalid]],
      ['speed 1 and 256', { minSpeed: 1, maxSpeed: 256 }, [E.SpeedRangeInvalid]],
      ['speed 256 and 256', { minSpeed: 256, maxSpeed: 256 }, [E.SpeedRangeInvalid]],
      ['speed -1 and 5', { minSpeed: -1, maxSpeed: 5 }, [E.SpeedRangeInvalid]],
      ['a fractional min speed', { minSpeed: 1.5, maxSpeed: 20 }, [E.SpeedRangeInvalid]],
      ['a fractional max speed', { minSpeed: 1, maxSpeed: 20.5 }, [E.SpeedRangeInvalid]],
      ['a missing min speed', { minSpeed: undefined }, [E.SpeedRangeInvalid]],
      ['a missing max speed', { maxSpeed: undefined }, [E.SpeedRangeInvalid]],
      ['a min speed that is not a number', { minSpeed: NaN }, [E.SpeedRangeInvalid]],
      ['a max speed that is not a number', { maxSpeed: NaN }, [E.SpeedRangeInvalid]],
      [
        'both speeds out of range, reported once',
        { minSpeed: 300, maxSpeed: 300 },
        [E.SpeedRangeInvalid],
      ],
    ])('%s', (_case, changes, expected) => {
      expect(check('servo', changes)).toEqual(expected);
    });

    it('checks the moves against the range only when the range is valid', () => {
      // range 0 would refuse every min move, and every max move
      expect(check('servo', { minPos: 50, maxPos: 50 })).toEqual([E.PositionRangeInvalid]);
      // the range-free limits still apply
      expect(check('servo', { minPos: 50, maxPos: 50, minMove: 0 })).toEqual([
        E.PositionRangeInvalid,
        E.MinMoveInvalid,
      ]);
      expect(check('servo', { minPos: 50, maxPos: 50, maxMove: 10 })).toEqual([
        E.PositionRangeInvalid,
        E.MaxMoveInvalid,
      ]);
    });

    it('ignores the servo fields on a GPIO span', () => {
      expect(check('gpio', { minPos: 50, maxPos: 10, minMove: 0, minSpeed: 999 })).toEqual([]);
    });
  });

  describe('overlap', () => {
    it.each<[string, TimedEvent[], SpanFieldError[]]>([
      ['a point on its end', [point('p', 15)], []],
      ['a point on its start', [point('p', 10)], [E.OverlapsEvent]],
      ['a span touching its end', [span('b', 15, 20)], []],
      ['a span over its end', [span('b', 14.9, 20)], [E.OverlapsEvent]],
    ])('%s', (_case, events, expected) => {
      expect(check('gpio', {}, events)).toEqual(expected);
    });

    it('ignores the edited span itself', () => {
      const events = [span('s', 10, 15)];
      expect(validateSpan(GPIO, 'gpio', events, 's')).toEqual([]);
      expect(validateSpan(GPIO, 'gpio', events)).toEqual([E.OverlapsEvent]);
    });

    it('is left to END_NOT_AFTER_START when the end is not after the start', () => {
      // a reversed [15, 10) would read as overlapping [2, 20)
      expect(check('gpio', { start: 15, end: 10 }, [span('b', 2, 20)])).toEqual([
        E.EndNotAfterStart,
      ]);
    });
  });

  it.each<[string, Partial<SpanFields>, SpanFieldError[]]>([
    [
      'a short span with reversed gaps',
      { end: 10.1, minGapS: 0.2, maxGapS: 0.1 },
      [E.SpanShorterThanMinGap, E.MaxGapBelowMinGap],
    ],
    [
      'a span reversed below 0',
      { start: -1, end: -2 },
      [E.StartOutOfRange, E.EndNotAfterStart, E.EndOutOfRange],
    ],
    [
      'a span shorter than the max gap, below the floor',
      { end: 10.1, minGapS: 0.01, maxGapS: 0.2 },
      [E.MinGapBelowFloor, E.MaxGapLongerThanSpan],
    ],
    [
      'a span shorter than both gaps',
      { end: 10.1, minGapS: 0.2, maxGapS: 0.3 },
      [E.SpanShorterThanMinGap, E.MaxGapLongerThanSpan],
    ],
  ])('keeps the table order for %s', (_case, changes, expected) => {
    expect(check('gpio', changes)).toEqual(expected);
  });

  it.each<[string, SpanKind, Partial<SpanFields>, SpanFieldError[]]>([
    ['a max gap as long as the span', 'gpio', { end: 12, maxGapS: 2 }, []],
    [
      'a max gap 1 ms longer than the span',
      'gpio',
      { end: 12, maxGapS: 2.001 },
      [E.MaxGapLongerThanSpan],
    ],
    ['a float-error max gap, judged in whole ms', 'gpio', { end: 12, maxGapS: 2.0004 }, []],
    [
      'an off-grid span, judged as stored (5.1 s)',
      'gpio',
      { start: 10.04, end: 15.06, maxGapS: 5.1 },
      [],
    ],
    [
      'a servo max gap longer than the span',
      'servo',
      { end: 11, maxGapS: 2 },
      [E.MaxGapLongerThanSpan],
    ],
    [
      'a reversed span, whose length is not judged',
      'gpio',
      { start: 15, end: 10, maxGapS: 9 },
      [E.EndNotAfterStart],
    ],
    ['a blank max gap', 'gpio', { end: 10.1, maxGapS: NaN }, [E.MaxGapBelowMinGap]],
  ])('max gap no longer than the span: %s (%s)', (_case, kind, changes, expected) => {
    expect(check(kind, changes)).toEqual(expected);
  });

  it('keeps the table order around the max-gap code, through to the overlap', () => {
    const changes = { start: 10, end: 10.1, minGapS: 0.3, maxGapS: 0.2, minMove: 0 };
    expect(check('servo', changes, [point('p', 10)])).toEqual([
      E.SpanShorterThanMinGap,
      E.MaxGapBelowMinGap,
      E.MaxGapLongerThanSpan,
      E.MinMoveInvalid,
      E.OverlapsEvent,
    ]);
  });

  it('throws for a kind that is neither gpio nor servo', () => {
    expect(() => validateSpan(GPIO, 'maestro' as SpanKind, [])).toThrow(/maestro/);
  });

  it('reports every broken rule at once, in the table order', () => {
    expect(
      check(
        'servo',
        {
          start: 599.9,
          end: 600.5,
          minGapS: 0.05,
          maxGapS: 0.01,
          minPos: 0,
          maxPos: 100,
          minMove: 0,
          maxMove: 101,
          minSpeed: 300,
        },
        [point('p', 600)],
      ),
    ).toEqual([
      E.EndOutOfRange,
      E.MinGapBelowFloor,
      E.MaxGapBelowMinGap,
      E.MinMoveInvalid,
      E.MaxMoveInvalid,
      E.SpeedRangeInvalid,
      E.OverlapsEvent,
    ]);
  });
});

describe('an event whose time is not a number', () => {
  // A NaN time would spread: every clamp on the lane would return NaN, and the
  // drag would write it into the dragged event. Each function names the event.
  const GPIO: SpanFields = { start: 10, end: 15, minGapS: 0.05, maxGapS: 0.4 };

  it.each([
    ['a point with no time', point('bad', NaN)],
    ['a span with no end', span('bad', 40, NaN)],
    [
      'a point whose time is null',
      { id: 'bad', time: null, endTime: null } as unknown as TimedEvent,
    ],
    ['a span that ends at Infinity', span('bad', 40, Infinity)],
  ])('makes every function throw, naming it: %s', (_case, bad) => {
    const lane = [bad, point('p', 30), span('s', 20, 25)];
    expect(() => findOverlap(lane, 10, 20)).toThrow(/'bad'/);
    expect(() => validateSpan(GPIO, 'gpio', lane)).toThrow(/'bad'/);
    expect(() => defaultSpanEnd(lane, 10, 0.1)).toThrow(/'bad'/);
    expect(() => clampPointTime(lane, 'p', 30, 35)).toThrow(/'bad'/);
    expect(() => clampSpanMove(lane, 's', 20, 22, 5)).toThrow(/'bad'/);
    expect(() => clampSpanEdge(lane, 's', 'end', 27, 0.5)).toThrow(/'bad'/);
  });
});

describe('two events sharing the dragged id', () => {
  // The free stretch skips every event with the dragged id, so a duplicate
  // would let the drag pass through it: a data bug, so each clamp throws.
  it('makes clampPointTime throw', () => {
    const lane = [point('p', 25), point('p', 28), span('a', 30, 40)];
    expect(() => clampPointTime(lane, 'p', 25, 50)).toThrow(/2 events share the id 'p'/);
  });

  it('makes clampSpanMove throw', () => {
    const lane = [span('s', 20, 25), span('s', 30, 35)];
    expect(() => clampSpanMove(lane, 's', 20, 40, 5)).toThrow(/2 events share the id 's'/);
  });

  it('makes clampSpanEdge throw', () => {
    const lane = [span('s', 20, 25), span('s', 30, 35)];
    expect(() => clampSpanEdge(lane, 's', 'end', 50, 0.5)).toThrow(/2 events share the id 's'/);
  });
});

describe('SpanFieldError', () => {
  it("holds the Contract's codes in its table order", () => {
    expect(Object.values(SpanFieldError)).toEqual([
      'START_OUT_OF_RANGE',
      'END_NOT_AFTER_START',
      'END_OUT_OF_RANGE',
      'SPAN_SHORTER_THAN_MIN_GAP',
      'MIN_GAP_BELOW_FLOOR',
      'MAX_GAP_BELOW_MIN_GAP',
      'MAX_GAP_LONGER_THAN_SPAN',
      'POSITION_RANGE_INVALID',
      'MIN_MOVE_INVALID',
      'MAX_MOVE_INVALID',
      'SPEED_RANGE_INVALID',
      'OVERLAPS_EVENT',
    ]);
  });
});

describe('spanHintRange', () => {
  // changes fall at start + k × gap before the end: ceil(T / gap) of them
  it.each([
    ['gaps that divide the length exactly (no change on the end)', 10, 0.4, 2, 5, 25],
    ['gaps that do not divide the length', 10, 0.3, 3, 4, 34],
    ['a length shorter than the max gap (only the change at the start)', 1, 0.5, 2, 1, 2],
    ['a division that floats just past a whole number', 0.9, 0.06, 0.06, 15, 15],
    ['a float-error length from end − start', 10.3 - 10, 0.1, 0.1, 3, 3],
    ['float-error gaps judged in whole ms', 1, 0.3 - 0.2, 0.3 - 0.2, 10, 10],
    ['an off-grid length as the 0.1 s grid stores it (5.04 s is 5.0 s)', 5.04, 0.1, 0.1, 50, 50],
  ])('counts %s', (_case, lengthS, minGapS, maxGapS, min, max) => {
    expect(spanHintRange(lengthS, minGapS, maxGapS)).toEqual({ min, max });
  });
});

describe('isSpanEvent', () => {
  it.each([
    ['an end time', true, { endTime: 15 }],
    ['an end time of 0', true, { endTime: 0 }],
    ['a null end time', false, { endTime: null }],
    ['no endTime field (an event object built without one)', false, {}],
  ])('an event with %s is a span: %s', (_case, expected, event) => {
    expect(isSpanEvent(event)).toBe(expected);
  });
});

describe('spanDragMode', () => {
  it('has 8 px edge zones, the drawn handles’ width', () => {
    expect(SPAN_EDGE_ZONE_PX).toBe(8);
    expect(SPAN_EDGE_ZONE_PX).toBe(SPAN_HANDLE_WIDTH);
  });

  // Judged on the drawn width (T-028): every bar has a handle inside each
  // end, the widened ones included, and the body between them.
  it.each([
    // the 56 px minimum: an 8 px handle, the 40 px icon zone, an 8 px handle
    [56, -1, 'start'],
    [56, 0, 'start'],
    [56, 7.9, 'start'],
    [56, 8, 'body'],
    [56, 47.9, 'body'],
    [56, 48, 'end'],
    [56, 55.9, 'end'],
    [56, 57, 'end'],
    [300, 7.9, 'start'],
    [300, 8, 'body'],
    [300, 291.9, 'body'],
    [300, 292, 'end'],
  ] as const)('a %f px bar pressed at %f px drags by its %s', (widthPx, localX, mode) => {
    expect(spanDragMode(localX, widthPx)).toBe(mode);
  });

  it.each([NaN, 0, -5, Infinity])('is a body drag on a bar whose width is %f', (widthPx) => {
    expect(spanDragMode(0, widthPx)).toBe('body');
  });
});

describe('spanEdgeMinLengthS', () => {
  it.each([
    ['the max gap', 50, 400, 0.4],
    ['the larger gap when a hand edit reversed them', 400, 50, 0.4],
    ['either when they are equal', 100, 100, 0.1],
  ])('is %s, in seconds', (_case, minGapMs, maxGapMs, expected) => {
    expect(spanEdgeMinLengthS(minGapMs, maxGapMs)).toBe(expected);
  });

  // Math.max counts a JSON null as 0, so a null max gap would leave only the
  // min gap, often under one step, as the limit; NaN makes clampSpanEdge let
  // the span grow but never shrink.
  it.each([
    ['a null min gap', null, 400],
    ['a null max gap', 50, null],
    ['a missing gap', undefined, 400],
    ['a NaN gap', 50, NaN],
    ['an infinite gap', 50, Infinity],
    ['a gap stored as text', '50', 400],
  ])('is NaN for %s', (_case, minGapMs, maxGapMs) => {
    expect(spanEdgeMinLengthS(minGapMs, maxGapMs)).toBeNaN();
  });
});

describe('snapToGrid and storedLengthS', () => {
  it.each([
    [1.23, 1.2],
    [1.25, 1.3],
    [0.1 + 0.2, 0.3],
    [600, 600],
  ])('snaps %f s to %f s', (seconds, expected) => {
    expect(snapToGrid(seconds)).toBe(expected);
  });

  it.each([
    [10, 15, 5],
    [10.04, 15.06, 5.1],
    [0.1, 0.3, 0.2],
  ])('stores [%f, %f) as %f s long', (start, end, expected) => {
    expect(storedLengthS(start, end)).toBe(expected);
  });
});
