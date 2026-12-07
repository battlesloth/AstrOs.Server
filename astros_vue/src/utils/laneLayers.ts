// Where boxes on one lane of the timeline overlap at the current zoom, and the
// order they go in by default (the timeline event layers spec, § 2 and § 3;
// T-029), and the ▲▼ control's arithmetic (§ 4; T-030, below). Pure:
// useEventBoxes gives it the lane's boxes and draws the result, and
// useLayerControl places the control and picks the box to raise.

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

// The ▲▼ control on a stretch (the timeline event layers spec, § 4; T-030).
// A stretch's ids are its boxes in time order; a lane's layer order is its
// ids bottom to top (laneLayerOrder), which may hold boxes outside the
// stretch.

// The place, in timeOrderIds, of the one highest in layerOrder, from 0.
function topIndex(timeOrderIds: readonly string[], layerOrder: readonly string[]): number {
  for (let i = layerOrder.length - 1; i >= 0; i--) {
    const place = timeOrderIds.indexOf(layerOrder[i]!);
    if (place !== -1) return place;
  }
  throw new Error(
    `None of [${timeOrderIds.join(', ')}] is in the lane's layer order [${layerOrder.join(', ')}]`,
  );
}

/**
 * n in "n of m": the place, counted from 1 in timeOrderIds, of the one
 * highest in layerOrder. Ids in layerOrder that aren't in timeOrderIds are
 * ignored. Throws if none of timeOrderIds is in layerOrder (a caller bug:
 * the stretch is out of date).
 */
export function layerPosition(
  timeOrderIds: readonly string[],
  layerOrder: readonly string[],
): number {
  return topIndex(timeOrderIds, layerOrder) + 1;
}

/**
 * The id to bring to the top: the next (up) or the previous (down) after the
 * one on top, in time order, wrapping at either end. Throws as
 * layerPosition does.
 */
export function cycleLayer(
  timeOrderIds: readonly string[],
  layerOrder: readonly string[],
  direction: 'up' | 'down',
): string {
  const count = timeOrderIds.length;
  const step = direction === 'up' ? 1 : count - 1;
  return timeOrderIds[(topIndex(timeOrderIds, layerOrder) + step) % count]!;
}

/**
 * The control's left x, in row px: centred on the part of the stretch inside
 * the visible lane, then moved to stay inside it. A lane narrower than the
 * control keeps the control's left end in view.
 */
export function layerControlX(
  stretch: LaneStripe,
  controlWidth: number,
  visible: LaneStripe,
): number {
  const left = Math.max(stretch.left, visible.left);
  const right = Math.min(stretch.right, visible.right);
  const centred = (left + right) / 2 - controlWidth / 2;
  return Math.max(visible.left, Math.min(centred, visible.right - controlWidth));
}
