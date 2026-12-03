import { TIMELINE_DURATION_SECONDS } from '@/composables/timelineConstants';

// The scripter's rules for random spans (T-021; spec
// .docs/specs/20261022-0748-random-span-events-design.md § Behavior,
// § Validation and § Scripter). Pure: the dialog, click-to-add and both
// drags ask these. (A channel swap moves a lane's events as they are and
// doesn't re-check them, T-025.)
//
// Times are seconds, like ScriptEvent.time, on a 0.1 s grid. Every
// comparison runs on whole deciseconds, so 0.1 + 0.2 never moves an event
// across a boundary, and every returned time is on the grid.

export const SPAN_TIME_STEP_S = 0.1;
export const TIMELINE_END_S = TIMELINE_DURATION_SECONDS;
export const GPIO_MIN_GAP_S = 0.02;
export const SERVO_MIN_GAP_S = 0.1;
export const DEFAULT_SPAN_LENGTH_S = 5;

// A point has endTime null; a span covers [time, endTime). An event that
// omits endTime is read as a point, as the API saves it (useEventConverter).
export interface TimedEvent {
  id: string;
  time: number;
  endTime: number | null;
}

export type SpanKind = 'gpio' | 'servo';

// The dialog's fields. The servo fields are read for a servo span only, and
// a missing one is invalid there. maxMove null (or missing) is blank.
export interface SpanFields {
  start: number;
  end: number;
  minGapS: number;
  maxGapS: number;
  minPos?: number;
  maxPos?: number;
  minMove?: number;
  maxMove?: number | null;
  speed?: number;
  acceleration?: number;
}

// What validateSpan found wrong; the dialog maps each to an i18n key.
export enum SpanFieldError {
  // start outside 0–600
  StartOutOfRange = 'START_OUT_OF_RANGE',
  EndNotAfterStart = 'END_NOT_AFTER_START',
  // end outside 0–600
  EndOutOfRange = 'END_OUT_OF_RANGE',
  SpanShorterThanMinGap = 'SPAN_SHORTER_THAN_MIN_GAP',
  // below 0.02 s for GPIO, 0.1 s for a servo
  MinGapBelowFloor = 'MIN_GAP_BELOW_FLOOR',
  MaxGapBelowMinGap = 'MAX_GAP_BELOW_MIN_GAP',
  // not 0 ≤ minPos < maxPos ≤ 100, in whole percent
  PositionRangeInvalid = 'POSITION_RANGE_INVALID',
  // not 1 ≤ minMove ≤ range / 2, in whole percent
  MinMoveInvalid = 'MIN_MOVE_INVALID',
  // set, and not minMove ≤ maxMove ≤ range, in whole percent
  MaxMoveInvalid = 'MAX_MOVE_INVALID',
  // speed or acceleration not a whole number in 0–255
  MotionOutOfRange = 'MOTION_OUT_OF_RANGE',
  // the span holds another event on the channel (findOverlap)
  OverlapsEvent = 'OVERLAPS_EVENT',
}

const DS_PER_S = Math.round(1 / SPAN_TIME_STEP_S);
const MS_PER_DS = 1000 / DS_PER_S;

function toDs(seconds: number): number {
  return Math.round(seconds * DS_PER_S);
}

// Gaps are stored as whole ms.
function toMs(seconds: number): number {
  return Math.round(seconds * 1000);
}

function fromDs(ds: number): number {
  return ds / DS_PER_S;
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), high);
}

const END_DS = toDs(TIMELINE_END_S);

// [start, end) in deciseconds; end is null for a point.
interface DsInterval {
  start: number;
  end: number | null;
}

function toInterval(event: TimedEvent): DsInterval {
  return { start: toDs(event.time), end: event.endTime == null ? null : toDs(event.endTime) };
}

// A span blocks [start, end): a point may sit on its end but not on its start
// or inside it, and two spans may touch. Points never block points.
function collides(a: DsInterval, b: DsInterval): boolean {
  if (a.end === null && b.end === null) return false;
  if (a.end === null) return b.start <= a.start && a.start < b.end!;
  if (b.end === null) return a.start <= b.start && b.start < a.end;
  return a.start < b.end && b.start < a.end;
}

/**
 * The earliest event on the channel that the point (`endTime` null) or span
 * `[time, endTime)` collides with, or null. `ignoreId` skips the event being
 * edited.
 */
export function findOverlap(
  events: TimedEvent[],
  time: number,
  endTime: number | null,
  ignoreId?: string,
): TimedEvent | null {
  const candidate: DsInterval = { start: toDs(time), end: endTime == null ? null : toDs(endTime) };

  let earliest: TimedEvent | null = null;
  for (const event of events) {
    if (event.id === ignoreId || !collides(candidate, toInterval(event))) continue;
    if (earliest === null || toDs(event.time) < toDs(earliest.time)) earliest = event;
  }
  return earliest;
}

// The free stretch around `place` on the channel, bounded by the nearest
// event on each side and by 0 and 600. `low` is the earliest start `place`
// may take; `high` is the latest time a point may take, or the furthest a
// span's end may reach (it may land on an event). Every drag stays inside
// it, so nothing jumps over an event. An event that already collides with
// `place` (a hand edit) doesn't bound it, so the two can be dragged apart.
function freeStretch(
  events: TimedEvent[],
  ignoreId: string,
  place: DsInterval,
): { low: number; high: number } {
  let low = 0;
  let high = END_DS;

  for (const event of events) {
    if (event.id === ignoreId) continue;
    const other = toInterval(event);
    if (place.end === null && other.end === null) continue;
    if (collides(place, other)) continue;

    if (other.start < place.start) {
      // behind: start on a span's end, or one step after a point
      low = Math.max(low, other.end ?? other.start + 1);
    } else {
      // ahead: a point stops one step before a span; a span's end may land on it
      high = Math.min(high, place.end === null ? other.start - 1 : other.start);
    }
  }

  return { low, high };
}

// minLengthS rounded up to the grid, and never less than one step. A value
// that isn't a finite number (a hand-edited span with no min gap) is one step.
function minLengthDs(minLengthS: number): number {
  if (!Number.isFinite(minLengthS)) return 1;
  return Math.max(1, Math.ceil(toMs(minLengthS) / MS_PER_DS));
}

/**
 * The time a dragged point stops at, moving from `fromTime` toward `toTime`.
 * Coming from the right it stops at a span's end; coming from the left, one
 * step (0.1 s) before a span's start; and at 0 and 600. It never jumps over a
 * span, however far one move goes. A span the point already sits inside (a
 * hand edit) doesn't block it, so the two can be dragged apart.
 */
export function clampPointTime(
  events: TimedEvent[],
  eventId: string,
  fromTime: number,
  toTime: number,
): number {
  const { low, high } = freeStretch(events, eventId, { start: toDs(fromTime), end: null });
  return fromDs(clamp(toDs(toTime), low, high));
}

/**
 * The start a dragged span stops at, moving from `fromStart` toward
 * `toStart` with its `length` unchanged. Its end may land exactly on the next
 * event; its start stops one step (0.1 s) after a point, or on a span's end;
 * and it stays within 0 to 600. It never jumps over an event, except one it
 * already overlaps (a hand edit), so the two can be dragged apart.
 */
export function clampSpanMove(
  events: TimedEvent[],
  spanId: string,
  fromStart: number,
  toStart: number,
  length: number,
): number {
  const from = toDs(fromStart);
  const lengthDs = toDs(length);
  const { low, high } = freeStretch(events, spanId, { start: from, end: from + lengthDs });
  return fromDs(clamp(toDs(toStart), low, high - lengthDs));
}

/**
 * The time a dragged edge of span `spanId` stops at, by the same boundary
 * rules as clampSpanMove, never making the span shorter than `minLengthS`
 * (rounded up to the grid). A span already shorter than that (stored before
 * its min gap grew) may grow but not shrink. Throws when `spanId` isn't a
 * span in `events`.
 */
export function clampSpanEdge(
  events: TimedEvent[],
  spanId: string,
  edge: 'start' | 'end',
  toTime: number,
  minLengthS: number,
): number {
  const dragged = events.find((event) => event.id === spanId);
  if (dragged?.endTime == null) {
    throw new Error(`clampSpanEdge: no span '${spanId}' in events`);
  }

  const place = toInterval(dragged);
  const end = place.end!;
  const { low, high } = freeStretch(events, spanId, place);
  const minDs = Math.min(minLengthDs(minLengthS), end - place.start);
  const to = toDs(toTime);

  return fromDs(
    edge === 'end' ? clamp(to, place.start + minDs, high) : clamp(to, low, end - minDs),
  );
}

/**
 * A new span's default end: `start` + 5 s, cut short at the next event on
 * the channel and at 600. Null when even `minLengthS` (rounded up to the
 * grid) doesn't fit, or when `start` is inside a span, on a point or a
 * span's start, below 0, or at or past 600. A span may start on another
 * span's end. `ignoreId` skips the event being switched to Random, which
 * sits on `start`.
 */
export function defaultSpanEnd(
  events: TimedEvent[],
  start: number,
  minLengthS: number,
  ignoreId?: string,
): number | null {
  const from = toDs(start);
  if (from < 0) return null;

  let end = Math.min(from + toDs(DEFAULT_SPAN_LENGTH_S), END_DS);
  for (const event of events) {
    if (event.id === ignoreId) continue;
    const other = toInterval(event);
    if (other.end !== null && other.start < from && from < other.end) return null;
    if (other.start >= from) end = Math.min(end, other.start);
  }

  return end - from >= minLengthDs(minLengthS) ? fromDs(end) : null;
}

const POSITION_MAX = 100;
const MOTION_MAX = 255;

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

// The server's converter (randomSpanProblems) skips a span whose positions,
// moves, speed or acceleration aren't whole numbers.
function isWhole(value: unknown): value is number {
  return Number.isInteger(value);
}

/**
 * Every rule of the spec's § Validation that `fields` breaks, in the
 * SpanFieldError order, each at most once. A field that isn't a finite
 * number breaks its own rule. A code that only follows from another is left
 * out: the length and the overlap are judged only when the end is after the
 * start, and the moves are held to the range only when the range is valid.
 * `ignoreId` skips the span being edited.
 */
export function validateSpan(
  fields: SpanFields,
  kind: SpanKind,
  events: TimedEvent[],
  ignoreId?: string,
): SpanFieldError[] {
  const errors: SpanFieldError[] = [];
  const start = isNumber(fields.start) ? toDs(fields.start) : null;
  const end = isNumber(fields.end) ? toDs(fields.end) : null;
  const minGapMs = isNumber(fields.minGapS) ? toMs(fields.minGapS) : null;
  const maxGapMs = isNumber(fields.maxGapS) ? toMs(fields.maxGapS) : null;
  const lengthDs = start !== null && end !== null && end > start ? end - start : null;
  const onTimeline = (ds: number | null) => ds !== null && ds >= 0 && ds <= END_DS;
  const floorMs = toMs(kind === 'servo' ? SERVO_MIN_GAP_S : GPIO_MIN_GAP_S);

  if (!onTimeline(start)) errors.push(SpanFieldError.StartOutOfRange);
  if (start !== null && end !== null && end <= start) errors.push(SpanFieldError.EndNotAfterStart);
  if (!onTimeline(end)) errors.push(SpanFieldError.EndOutOfRange);
  if (lengthDs !== null && minGapMs !== null && lengthDs * MS_PER_DS < minGapMs) {
    errors.push(SpanFieldError.SpanShorterThanMinGap);
  }
  if (minGapMs === null || minGapMs < floorMs) errors.push(SpanFieldError.MinGapBelowFloor);
  if (maxGapMs === null || (minGapMs !== null && maxGapMs < minGapMs)) {
    errors.push(SpanFieldError.MaxGapBelowMinGap);
  }
  if (kind === 'servo') errors.push(...servoErrors(fields));
  if (lengthDs !== null && findOverlap(events, fields.start, fields.end, ignoreId) !== null) {
    errors.push(SpanFieldError.OverlapsEvent);
  }

  return errors;
}

function servoErrors(fields: SpanFields): SpanFieldError[] {
  const { minPos, maxPos, minMove, maxMove, speed, acceleration } = fields;
  const errors: SpanFieldError[] = [];
  const range =
    isWhole(minPos) && isWhole(maxPos) && 0 <= minPos && minPos < maxPos && maxPos <= POSITION_MAX
      ? maxPos - minPos
      : null;

  if (range === null) errors.push(SpanFieldError.PositionRangeInvalid);
  if (!isWhole(minMove) || minMove < 1 || (range !== null && minMove > range / 2)) {
    errors.push(SpanFieldError.MinMoveInvalid);
  }
  if (
    maxMove != null &&
    (!isWhole(maxMove) ||
      (isWhole(minMove) && maxMove < minMove) ||
      (range !== null && maxMove > range))
  ) {
    errors.push(SpanFieldError.MaxMoveInvalid);
  }
  if (![speed, acceleration].every((v) => isWhole(v) && v >= 0 && v <= MOTION_MAX)) {
    errors.push(SpanFieldError.MotionOutOfRange);
  }

  return errors;
}

/**
 * How many changes a span of `lengthS` makes, from all gaps at `maxGapS`
 * (min) to all at `minGapS` (max): the changes at start + k × gap that fall
 * before the end, ceil(T / gap), counting the first at the start. The
 * length is judged on the 0.1 s grid and the gaps in whole ms. Pass the
 * length from grid-rounded start and end, as stored: a raw end − start of
 * off-grid times can be one step off. Servo travel can stretch gaps, which this leaves out. Gaps must
 * be above 0: show the hint only when validateSpan finds no time or gap error.
 */
export function spanHintRange(
  lengthS: number,
  minGapS: number,
  maxGapS: number,
): { min: number; max: number } {
  const lengthMs = toDs(lengthS) * MS_PER_DS;
  return {
    min: Math.ceil(lengthMs / toMs(maxGapS)),
    max: Math.ceil(lengthMs / toMs(minGapS)),
  };
}
