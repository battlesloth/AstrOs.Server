// Where boxes on one lane of the timeline overlap at the current zoom, and the
// order they go in by default (the timeline event layers spec, § 2 and § 3;
// T-029). Pure: useEventBoxes gives it the lane's boxes and draws the result.

/** A box on a lane as drawn at the current zoom. */
export interface LaneBox {
  id: string;
  kind: 'point' | 'span';
  /** seconds; a span's start */
  time: number;
  /** the drawn extent, in row pixels: a point's 60 px box, a bar's drawn width */
  left: number;
  right: number;
}

/** A stretch of a lane where the same two or more boxes cover every x. */
export interface OverlapStretch {
  left: number;
  right: number;
  /** the boxes covering it, in time order, ties in the order they were given */
  ids: string[];
}

/** An amber stripe along a lane's top: stretches that run together, joined. */
export interface LaneStripe {
  left: number;
  right: number;
}

/**
 * The maximal stretches, left to right, where the same two or more boxes
 * cover every x. Boxes that only touch don't overlap, and a box whose extent
 * isn't a finite, positive width covers nothing. One sort of the extents'
 * ends, then a sweep: n log n for the sort, plus sorting each stretch's
 * ids, not a check of every pair.
 */
export function overlapStretches(boxes: readonly LaneBox[]): OverlapStretch[] {
  // +1 where a box starts, −1 where it ends; i is the box's index in boxes.
  const ends: { x: number; step: 1 | -1; i: number }[] = [];
  boxes.forEach((box, i) => {
    if (!Number.isFinite(box.left) || !Number.isFinite(box.right) || box.right <= box.left) return;
    ends.push({ x: box.left, step: 1, i }, { x: box.right, step: -1, i });
  });
  ends.sort((a, b) => a.x - b.x);

  // Time order, ties by index: the order the boxes were given.
  const byTime = (a: number, b: number) => {
    const ta = boxes[a]!.time;
    const tb = boxes[b]!.time;
    return ta < tb ? -1 : ta > tb ? 1 : a - b;
  };

  const stretches: OverlapStretch[] = [];
  const open = new Set<number>();
  let fromX = 0;
  for (const { x, step, i } of ends) {
    // A stretch runs from one end to the next. Ends at the same x have
    // nothing between them, so a box ending where another starts never
    // shares a stretch with it.
    if (open.size >= 2 && x > fromX) {
      const ids = [...open].sort(byTime).map((j) => boxes[j]!.id);
      stretches.push({ left: fromX, right: x, ids });
    }
    if (step === 1) open.add(i);
    else open.delete(i);
    fromX = x;
  }
  return stretches;
}

/** The stripes to draw: stretches that touch, joined into one. */
export function overlapStripes(stretches: readonly OverlapStretch[]): LaneStripe[] {
  const stripes: LaneStripe[] = [];
  for (const { left, right } of stretches) {
    const last = stripes[stripes.length - 1];
    if (last && left <= last.right) last.right = Math.max(last.right, right);
    else stripes.push({ left, right });
  }
  return stripes;
}

/**
 * The stretch under x, its left end included and its right end not, or null.
 * The stretches are overlapStretches' result: left to right, not
 * overlapping (neighbours may share an end).
 */
export function stretchAt(stretches: readonly OverlapStretch[], x: number): OverlapStretch | null {
  // The last stretch starting at or left of x.
  let lo = 0;
  let hi = stretches.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (stretches[mid]!.left <= x) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  const stretch = stretches[found];
  return stretch && x < stretch.right ? stretch : null;
}

/**
 * The default order on a lane: negative when a goes below b. A span goes
 * below a point, since the bar stays mostly visible around it; of two of a
 * kind, the earlier goes below, so a later point, or the next bar's start
 * handle, shows. The same kind at the same time gives 0: the caller puts the
 * newer box above.
 */
export function compareDefaultLayer(
  a: Pick<LaneBox, 'kind' | 'time'>,
  b: Pick<LaneBox, 'kind' | 'time'>,
): number {
  if (a.kind !== b.kind) return a.kind === 'span' ? -1 : 1;
  return a.time < b.time ? -1 : a.time > b.time ? 1 : 0;
}
