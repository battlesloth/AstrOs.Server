import { TIMELINE_DURATION_SECONDS } from '@/composables/timelineConstants';
import { assertNever } from '@/utils/assertNever';
import { SPAN_HANDLE_WIDTH } from '@/utils/spanBarLayout';

// The scripter's rules for random spans (T-021; spec
// .docs/specs/20261022-0748-random-span-events-design.md § Behavior,
// § Validation and § Scripter). Pure: the event dialogs (T-022), the
// timeline (T-023) and the drags (T-024) ask these.
//
// Times are seconds, like ScriptEvent.time, on a 0.1 s grid. Every time
// comparison runs on whole deciseconds, so 0.1 + 0.2 never moves an event
// across a boundary, and every returned time is on the grid. Gaps are
// judged in whole ms, as stored.

export const SPAN_TIME_STEP_S = 0.1;
export const TIMELINE_END_S = TIMELINE_DURATION_SECONDS;
export const GPIO_MIN_GAP_S = 0.02;
export const SERVO_MIN_GAP_S = 0.1;
export const DEFAULT_SPAN_LENGTH_S = 5;

// A point has endTime null; a span covers [time, endTime). An event that
// omits endTime is read as a point, as the API saves it (script_repository).
export interface TimedEvent {
  id: string;
  time: number;
  endTime: number | null;
}

// A span has an endTime; null or missing is a point, as the API saves it
// (script_repository). Prefer this to testing endTime inline.
export function isSpanEvent<T extends { endTime?: number | null }>(
  event: T,
): event is T & { endTime: number } {
  return event.endTime != null;
}

// 'gpio' is an ESP GPIO or Maestro digital channel; 'servo' a Maestro servo.
export type SpanKind = 'gpio' | 'servo';

// The dialog's fields. The servo fields are read for a servo span only, and
// a missing one other than maxMove is invalid there. maxMove null (or
// missing) is blank.
export interface SpanFields {
  start: number;
  end: number;
  minGapS: number;
  maxGapS: number;
  minPos?: number;
  maxPos?: number;
  minMove?: number;
  maxMove?: number | null;
  minSpeed?: number;
  maxSpeed?: number;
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
  // longer than end − start: a wait past the end makes no change
  MaxGapLongerThanSpan = 'MAX_GAP_LONGER_THAN_SPAN',
  // not 0 ≤ minPos < maxPos ≤ 100, in whole percent
  PositionRangeInvalid = 'POSITION_RANGE_INVALID',
  // not 1 ≤ minMove ≤ range, in whole percent
  MinMoveInvalid = 'MIN_MOVE_INVALID',
  // set, and not minMove ≤ maxMove ≤ range, in whole percent
  MaxMoveInvalid = 'MAX_MOVE_INVALID',
  // not minSpeed = maxSpeed = 0, nor whole numbers with 1 ≤ minSpeed ≤ maxSpeed ≤ 255
  SpeedRangeInvalid = 'SPEED_RANGE_INVALID',
  // the span collides with another event on the channel (findOverlap)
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

// A time on the 0.1 s grid, as the API stores it.
export function snapToGrid(seconds: number): number {
  return fromDs(toDs(seconds));
}

// The length of [start, end) as stored: the grid-rounded end minus the
// grid-rounded start. A raw end − start of off-grid times can be a step off.
export function storedLengthS(start: number, end: number): number {
  return fromDs(toDs(end) - toDs(start));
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

// Throws for a time that isn't a number, naming the event: it can't come
// from the API (JSON has no NaN), so it's a bug, and a clamp would spread it
// to the dragged event.
function toInterval(event: TimedEvent): DsInterval {
  if (!isNumber(event.time) || (event.endTime != null && !isNumber(event.endTime))) {
    throw new Error(`span rules: event '${event.id}' has a time that is not a number`);
  }
  return { start: toDs(event.time), end: event.endTime == null ? null : toDs(event.endTime) };
}

// A span blocks [start, end): a point may sit on its end but not on its start
// or inside it, and two spans may touch. Points never block points.
function collides(a: DsInterval, b: DsInterval): boolean {
  if (a.end === null && b.end === null) return false;
  if (a.end === null) return b.end !== null && b.start <= a.start && a.start < b.end;
  if (b.end === null) return a.start <= b.start && b.start < a.end;
  return a.start < b.end && b.start < a.end;
}

// The event being edited, which the dialog's checks skip. An omitted
// ignoreId skips nothing, even an event that has no id.
function isIgnored(event: TimedEvent, ignoreId: string | undefined): boolean {
  return ignoreId !== undefined && event.id === ignoreId;
}

/**
 * The earliest event on the channel that the point (`endTime` null) or span
 * `[time, endTime)` collides with, or null. `ignoreId` skips the event being
 * edited. The candidate must be numbers, with `endTime` after `time`
 * (validateSpan checks first); for any other the result is unspecified (a
 * reversed span can still match one it straddles).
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
    if (isIgnored(event, ignoreId) || !collides(candidate, toInterval(event))) continue;
    if (earliest === null || toDs(event.time) < toDs(earliest.time)) earliest = event;
  }
  return earliest;
}

/**
 * The earliest event on the channel that a copy at `time` (`endTime` null: a
 * point) or `[time, endTime)` can't share it with, or null when it fits
 * (T-049). That is what findOverlap reports, and, for a point, a point at the
 * same stored time: the editor allows two there, a copy doesn't.
 */
export function findCopyConflict(
  events: TimedEvent[],
  time: number,
  endTime: number | null,
): TimedEvent | null {
  const overlap = findOverlap(events, time, endTime);
  // A span over a point starts no later than it, so it is the one to report.
  if (overlap !== null || endTime != null) return overlap;
  const at = toDs(time);
  return events.find((event) => event.endTime == null && toDs(event.time) === at) ?? null;
}

// The free stretch around `place` on the channel, bounded by the nearest
// event that can block it on each side (only spans, for a point) and by 0
// and 600. `low` is the earliest start `place` may take; `high` is the
// latest time a point may take, or the furthest a span's end may reach (it
// may land on an event). Every drag stays inside it, so nothing jumps over
// an event. An event that already collides with `place` (left by a hand
// edit or a path that didn't check) doesn't bound it, so the two can be
// dragged apart.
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

// minLengthS (judged in whole ms) rounded up to the grid, and never less
// than one step. The callers handle a value that isn't a finite number.
function minLengthDs(minLengthS: number): number {
  return Math.max(1, Math.ceil(toMs(minLengthS) / MS_PER_DS));
}

// A clamp's origin and length must be finite numbers; anything else is a
// caller bug, so it fails loudly.
function finiteOrThrow(value: number, name: string, fn: string): number {
  if (!isNumber(value)) throw new Error(`${fn}: ${name} ${value} is not a number`);
  return value;
}

// A pointer target may be ±Infinity (it stops at the boundary), but NaN
// can't be judged, and returning the origin would snap the drag back.
function targetOrThrow(value: number, name: string, fn: string): number {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    throw new Error(`${fn}: ${name} ${value} is not a number`);
  }
  return value;
}

// The free stretch skips every event with the dragged id, so a second event
// sharing it would let the drag pass through that event: a data bug.
function checkUniqueId(events: TimedEvent[], id: string, fn: string) {
  const count = events.filter((e) => e.id === id).length;
  if (count > 1) throw new Error(`${fn}: ${count} events share the id '${id}'`);
}

// clampPointTime and clampSpanMove skip the event `id` names, so the id of
// the wrong kind of event would let the drag pass through that event: throw.
// An id that isn't in `events` is allowed, since they take the dragged
// event's place from their arguments.
function checkDraggedKind(events: TimedEvent[], id: string, kind: 'point' | 'span', fn: string) {
  // every match: the free stretch skips every event with this id
  if (events.some((e) => e.id === id && (e.endTime == null) !== (kind === 'point'))) {
    const other = kind === 'point' ? 'span' : 'point';
    throw new Error(`${fn}: '${id}' is a ${other}, not the dragged ${kind}`);
  }
}

/**
 * The time a dragged point stops at, moving from `fromTime` toward `toTime`.
 * Coming from the right it stops at a span's end; coming from the left, one
 * step (0.1 s) before a span's start; and at 0 and 600. It never jumps over a
 * span, however far one move goes. A span the point already sits inside
 * (left by a hand edit or a path that didn't check) doesn't block it, so the
 * two can be dragged apart. A `toTime` of ±Infinity stops at the boundary.
 *
 * The point's place is `fromTime`, so an `eventId` not in `events` is fine
 * (unlike clampSpanEdge, which reads the span from `events`). Throws when
 * `fromTime` isn't a finite number, `toTime` is NaN, `eventId` names a span
 * (which would be skipped and let the point through it) or more than one
 * event, or an event it reads has a time that isn't a number.
 */
export function clampPointTime(
  events: TimedEvent[],
  eventId: string,
  fromTime: number,
  toTime: number,
): number {
  checkDraggedKind(events, eventId, 'point', 'clampPointTime');
  checkUniqueId(events, eventId, 'clampPointTime');
  const from = toDs(finiteOrThrow(fromTime, 'fromTime', 'clampPointTime'));
  targetOrThrow(toTime, 'toTime', 'clampPointTime');

  const { low, high } = freeStretch(events, eventId, { start: from, end: null });
  return fromDs(clamp(toDs(toTime), low, high));
}

/**
 * The start a dragged span stops at, moving from `fromStart` toward
 * `toStart` with its `length` unchanged. Its end may land exactly on the next
 * event; its start stops one step (0.1 s) after a point, or on a span's end;
 * and it stays within 0 to 600. It never jumps over an event, except one it
 * already overlaps (left by a hand edit or a path that didn't check), so the
 * two can be dragged apart. A `toStart` of ±Infinity stops at the boundary;
 * a span too long for its free stretch (stored before T-009) stays at
 * `fromStart`.
 *
 * Pass `length` as stored, the grid-rounded end minus the grid-rounded start,
 * and set the new end to the returned start plus that length. A raw
 * `endTime − time` of off-grid times can round a step the other way when
 * saved, and put the end one step into the next event. The span's place is
 * `fromStart`, so a `spanId` not in `events` is fine. Throws when `fromStart`
 * or `length` isn't a finite number, `length` rounds to under one step,
 * `toStart` is NaN, `spanId` names a point or more than one event, or an
 * event it reads has a time that isn't a number.
 */
export function clampSpanMove(
  events: TimedEvent[],
  spanId: string,
  fromStart: number,
  toStart: number,
  length: number,
): number {
  checkDraggedKind(events, spanId, 'span', 'clampSpanMove');
  checkUniqueId(events, spanId, 'clampSpanMove');
  const from = toDs(finiteOrThrow(fromStart, 'fromStart', 'clampSpanMove'));
  const lengthDs = toDs(finiteOrThrow(length, 'length', 'clampSpanMove'));
  if (lengthDs < 1) throw new Error(`clampSpanMove: length ${length} is under one 0.1 s step`);
  targetOrThrow(toStart, 'toStart', 'clampSpanMove');

  const { low, high } = freeStretch(events, spanId, { start: from, end: from + lengthDs });
  const latest = high - lengthDs;
  return fromDs(latest < low ? from : clamp(toDs(toStart), low, latest));
}

/**
 * The time a dragged edge of span `spanId` stops at, by the same boundary
 * rules as clampSpanMove, never making the span shorter than `minLengthS`
 * (judged in whole ms, rounded up to the grid, and at least one step). It
 * reads the span's place from `events`. A span already shorter than that
 * (left by SQL, a raw PUT or data from before the rule), or a `minLengthS`
 * that isn't a number, may grow but not shrink. A `toTime` of ±Infinity
 * stops at the boundary; a span whose shortest length doesn't fit its free
 * stretch (stored partly outside 0–600) stays where it is. Throws when
 * `spanId` isn't a span in `events`, names more than one event, or doesn't
 * end after it starts, `toTime` is NaN, or an event it reads (the span
 * included) has a time that isn't a number.
 */
export function clampSpanEdge(
  events: TimedEvent[],
  spanId: string,
  edge: 'start' | 'end',
  toTime: number,
  minLengthS: number,
): number {
  checkUniqueId(events, spanId, 'clampSpanEdge');
  const dragged = events.find((event) => event.id === spanId);
  if (dragged?.endTime == null) {
    throw new Error(`clampSpanEdge: no span '${spanId}' in events`);
  }

  const place = toInterval(dragged);
  const start = place.start;
  const end = place.end ?? start;
  if (!(end > start)) {
    throw new Error(`clampSpanEdge: span '${spanId}' doesn't end after it starts`);
  }
  targetOrThrow(toTime, 'toTime', 'clampSpanEdge');

  const { low, high } = freeStretch(events, spanId, { start, end });
  const length = end - start;
  // a min length that isn't a number (a hand edit, or the wrong field) can't
  // be judged, so the span may grow but never shrink
  const minDs = isNumber(minLengthS) ? Math.min(minLengthDs(minLengthS), length) : length;
  const to = toDs(toTime);

  switch (edge) {
    case 'end': {
      const shortest = start + minDs;
      return fromDs(shortest > high ? end : clamp(to, shortest, high));
    }
    case 'start': {
      const latest = end - minDs;
      return fromDs(low > latest ? start : clamp(to, low, latest));
    }
    default:
      return assertNever(edge);
  }
}

// A bar's edge zones, where a press resizes its span instead of moving it:
// its handles, so the drawn handle and its hit zone can't drift apart.
export const SPAN_EDGE_ZONE_PX = SPAN_HANDLE_WIDTH;

export type SpanDragMode = 'body' | 'start' | 'end';

/**
 * What a press on a span's bar drags, from where it lands (`localX`, from the
 * bar's left edge) and the bar's drawn width: the start edge on the handle
 * in its first SPAN_EDGE_ZONE_PX, the end edge on the handle in its last, and
 * the whole span between, at every size (T-028; Jeff, 2026-12-05). On a
 * widened bar the end handle is at the drawn end, past the true end, and
 * everything between the handles, the greyed-out part included, is body. A
 * width that isn't a finite number above 0 is all body.
 */
export function spanDragMode(localX: number, widthPx: number): SpanDragMode {
  if (!(Number.isFinite(widthPx) && widthPx > 0)) return 'body';
  if (localX < SPAN_EDGE_ZONE_PX) return 'start';
  if (localX >= widthPx - SPAN_EDGE_ZONE_PX) return 'end';
  return 'body';
}

/**
 * The shortest an edge drag may make a span, for clampSpanEdge's
 * `minLengthS`: the larger of its two gaps (stored in ms), in seconds. That's
 * its max gap, unless a hand edit reversed them, and it keeps both length
 * rules. NaN unless both are finite numbers: Math.max counts a JSON null as 0,
 * so a null max gap would leave only the min gap, often under one 0.1 s step,
 * as the limit. With NaN, clampSpanEdge lets the span grow but never shrink.
 */
export function spanEdgeMinLengthS(minGapMs: unknown, maxGapMs: unknown): number {
  return isNumber(minGapMs) && isNumber(maxGapMs) ? Math.max(minGapMs, maxGapMs) / 1000 : NaN;
}

/**
 * A new span's default end: `start` + 5 s, cut short at the next event on
 * the channel and at 600. Null when even `minLengthS` (judged in whole ms,
 * rounded up to the grid) doesn't fit, or when `start` is inside a span, on
 * a point or a span's start, below 0, or at or past 600. A span may start on
 * another span's end, and a `minLengthS` that isn't a number never fits.
 * `ignoreId` skips the event being switched to Random, which sits on `start`.
 */
export function defaultSpanEnd(
  events: TimedEvent[],
  start: number,
  minLengthS: number,
  ignoreId?: string,
): number | null {
  const from = toDs(start);
  if (from < 0 || !isNumber(minLengthS)) return null;

  let end = Math.min(from + toDs(DEFAULT_SPAN_LENGTH_S), END_DS);
  for (const event of events) {
    if (isIgnored(event, ignoreId)) continue;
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
// moves or speeds aren't whole numbers.
function isWhole(value: unknown): value is number {
  return Number.isInteger(value);
}

/**
 * Every rule of the spec's § Validation that `fields` breaks, in the
 * SpanFieldError order, each at most once. A field that isn't a finite
 * number breaks its own rule. A code that only follows from another is left
 * out: the length (against both gaps) and the overlap are judged only when
 * the end is after the start, the max gap is held to the min gap only when
 * the min gap is a number, the moves are held to the range only when the
 * range is valid, and the max move to the min move only when the min move is
 * a whole number. A span shorter than the min gap is also shorter than a
 * valid max gap, and reports both: reaching the min gap alone wouldn't do.
 * `ignoreId` skips the span being edited. Throws for a kind other than gpio
 * or servo.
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
  const floorMs = gapFloorMs(kind);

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
  if (lengthDs !== null && maxGapMs !== null && maxGapMs > lengthDs * MS_PER_DS) {
    errors.push(SpanFieldError.MaxGapLongerThanSpan);
  }
  if (kind === 'servo') errors.push(...servoErrors(fields));
  if (lengthDs !== null && findOverlap(events, fields.start, fields.end, ignoreId) !== null) {
    errors.push(SpanFieldError.OverlapsEvent);
  }

  return errors;
}

function gapFloorMs(kind: SpanKind): number {
  switch (kind) {
    case 'gpio':
      return toMs(GPIO_MIN_GAP_S);
    case 'servo':
      return toMs(SERVO_MIN_GAP_S);
    default:
      return assertNever(kind);
  }
}

function servoErrors(fields: SpanFields): SpanFieldError[] {
  const { minPos, maxPos, minMove, maxMove, minSpeed, maxSpeed } = fields;
  const errors: SpanFieldError[] = [];
  const range =
    isWhole(minPos) && isWhole(maxPos) && 0 <= minPos && minPos < maxPos && maxPos <= POSITION_MAX
      ? maxPos - minPos
      : null;

  if (range === null) errors.push(SpanFieldError.PositionRangeInvalid);
  if (!isWhole(minMove) || minMove < 1 || (range !== null && minMove > range)) {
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
  // 0 (unlimited) only as a pair: a range from 0 would mix "unlimited" into it.
  const speedValid =
    isWhole(minSpeed) &&
    isWhole(maxSpeed) &&
    ((minSpeed === 0 && maxSpeed === 0) ||
      (minSpeed >= 1 && minSpeed <= maxSpeed && maxSpeed <= MOTION_MAX));
  if (!speedValid) errors.push(SpanFieldError.SpeedRangeInvalid);

  return errors;
}

/**
 * How many changes a span of `lengthS` makes, from all gaps at `maxGapS`
 * (min) to all at `minGapS` (max): the changes at start + k × gap that fall
 * before the end, ceil(T / gap), counting the first at the start. The
 * length is judged on the 0.1 s grid and the gaps in whole ms. Pass the
 * length from grid-rounded start and end, as stored: a raw end − start of
 * off-grid times can be one step off. Servo travel can stretch gaps, which
 * this leaves out. Gaps must be above 0: show the hint only when
 * validateSpan finds no time or gap error.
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
