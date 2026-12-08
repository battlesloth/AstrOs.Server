// Where boxes on one lane of the timeline overlap at the current zoom, and the
// order they go in by default (the timeline event layers spec, § 2 and § 3;
// T-029), and the ▲▼ control's groups and arithmetic (§ 4; T-030, below).
// Pure: useEventBoxes gives it the lane's boxes and draws the result, and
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

// The extent under x, its left end included and its right end not, or null,
// from extents left to right that don't overlap (neighbours may share an end).
function extentAt<T extends LaneStripe>(extents: readonly T[], x: number): T | null {
  // The last extent starting at or left of x.
  let lo = 0;
  let hi = extents.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (extents[mid]!.left <= x) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  const extent = extents[found];
  return extent && x < extent.right ? extent : null;
}

/**
 * The stretch under x, its left end included and its right end not, or null.
 * The stretches are overlapStretches' result: left to right, not
 * overlapping (neighbours may share an end).
 */
export function stretchAt(stretches: readonly OverlapStretch[], x: number): OverlapStretch | null {
  return extentAt(stretches, x);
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

// The ▲▼ control on a group (the timeline event layers spec, § 4; T-030).
// A group's ids are its boxes in time order; a lane's layer order is its
// ids bottom to top (laneLayerOrder), which may hold boxes outside the
// group.

// Type-only: no such field exists at run time.
declare const overlapGroupBrand: unique symbol;

/**
 * What one ▲▼ control covers: a stripe, and every box in any of its
 * stretches (Jeff, 2026-12-08). Its boxes need not all overlap each other:
 * in a chain A–B, B–C whose stretches touch, A and C are in one group. Only
 * overlapGroups makes one: a group has the shape of an OverlapStretch, and
 * the brand keeps a stretch from being passed as one.
 */
export interface OverlapGroup {
  /** the stripe's extent, in row px */
  readonly left: number;
  readonly right: number;
  /** its boxes in time order, ties in the order they were given; two or more */
  readonly ids: readonly string[];
  readonly [overlapGroupBrand]: true;
}

function asGroup(left: number, right: number, ids: readonly string[]): OverlapGroup {
  return { left, right, ids } as OverlapGroup;
}

/**
 * One group for each stripe overlapStripes draws from these boxes' stretches,
 * left to right, with every box in any of them: each group spans exactly its
 * stripe. Groups never share an end (touching stretches join); a box can be
 * in two groups, over the gap between their stripes. A lane's box ids are
 * unique: one given twice throws.
 */
export function overlapGroups(boxes: readonly LaneBox[]): OverlapGroup[] {
  // Where each box was given, for time order with ties as given.
  const place = new Map<string, number>();
  boxes.forEach((box, i) => {
    if (place.has(box.id)) throw new Error(`Box ${box.id} is on the lane twice`);
    place.set(box.id, i);
  });
  const byTime = (a: string, b: string) => {
    const i = place.get(a)!;
    const j = place.get(b)!;
    const ta = boxes[i]!.time;
    const tb = boxes[j]!.time;
    return ta < tb ? -1 : ta > tb ? 1 : i - j;
  };

  // Each stripe takes the stretches it was drawn from, in order: a stretch
  // lies inside one stripe, and the next stripe starts past this one's end.
  const stretches = overlapStretches(boxes);
  let next = 0;
  return overlapStripes(stretches).map(({ left, right }) => {
    const ids = new Set<string>();
    while (next < stretches.length && stretches[next]!.left < right) {
      for (const id of stretches[next]!.ids) ids.add(id);
      next++;
    }
    return asGroup(left, right, [...ids].sort(byTime));
  });
}

/**
 * The group under x, its left end included and its right end not, or null.
 * The groups are overlapGroups' result: left to right, never sharing an end.
 */
export function groupAt(groups: readonly OverlapGroup[], x: number): OverlapGroup | null {
  return extentAt(groups, x);
}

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
 * the group is out of date).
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
 * The control's left x, in row px: centred on the part of the stripe (its
 * group's extent) inside the visible lane, then moved to stay inside it. A
 * lane narrower than the control keeps the control's left end in view.
 */
export function layerControlX(
  stripe: LaneStripe,
  controlWidth: number,
  visible: LaneStripe,
): number {
  const left = Math.max(stripe.left, visible.left);
  const right = Math.min(stripe.right, visible.right);
  const centred = (left + right) / 2 - controlWidth / 2;
  return Math.max(visible.left, Math.min(centred, visible.right - controlWidth));
}
