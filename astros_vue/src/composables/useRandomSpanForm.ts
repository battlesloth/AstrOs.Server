import { computed, readonly, ref } from 'vue';
import type { RandomMaestroEvent, ScriptEvent } from '@/models';
import {
  defaultSpanEnd,
  findOverlap,
  spanHintRange,
  validateSpan,
  GPIO_MIN_GAP_S,
  SERVO_MIN_GAP_S,
  SPAN_TIME_STEP_S,
  SpanFieldError,
  type SpanFields,
  type SpanKind,
  type TimedEvent,
} from '@/utils/spanRules';
import { assertNever } from '@/utils/assertNever';
import type {
  NumberInput,
  RandomSpanForm,
  RandomSpanHint,
} from '@/components/modals/scripter/randomSpanFields/types';

// The Single / Random state of the servo and GPIO event dialogs (T-022;
// spec .docs/specs/20261022-0748-random-span-events-design.md § Dialog).
// The rules themselves are spanRules' (T-021); this holds the form, its
// defaults and what Save writes.

const DS_PER_S = Math.round(1 / SPAN_TIME_STEP_S);
const DEFAULT_MAX_GAP_S = 1;

// Which codes hide the hint. spanHintRange needs valid times and gaps, so
// every time and gap code does, the two length-vs-gap ones included; the
// servo codes don't change the count. A Record, so a new code must be sorted.
const HIDES_HINT: Record<SpanFieldError, boolean> = {
  [SpanFieldError.StartOutOfRange]: true,
  [SpanFieldError.EndNotAfterStart]: true,
  [SpanFieldError.EndOutOfRange]: true,
  [SpanFieldError.SpanShorterThanMinGap]: true,
  [SpanFieldError.MinGapBelowFloor]: true,
  [SpanFieldError.MaxGapBelowMinGap]: true,
  [SpanFieldError.MaxGapLongerThanSpan]: true,
  [SpanFieldError.PositionRangeInvalid]: false,
  [SpanFieldError.MinMoveInvalid]: false,
  [SpanFieldError.MaxMoveInvalid]: false,
  [SpanFieldError.MotionOutOfRange]: false,
  [SpanFieldError.OverlapsEvent]: false,
};

export function gapFloorS(kind: SpanKind): number {
  switch (kind) {
    case 'servo':
      return SERVO_MIN_GAP_S;
    case 'gpio':
      return GPIO_MIN_GAP_S;
    default:
      return assertNever(kind);
  }
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function toDs(seconds: number): number {
  return Math.round(seconds * DS_PER_S);
}

// A time on the 0.1 s grid, as the API stores it.
function snap(seconds: number): number {
  return toDs(seconds) / DS_PER_S;
}

// The length of [start, end) as stored, on the grid.
function storedLengthS(start: number, end: number): number {
  return (toDs(end) - toDs(start)) / DS_PER_S;
}

// validateSpan reads a non-number as breaking its field's rule.
function asNumber(value: NumberInput): number {
  return value === '' ? NaN : value;
}

// A stored value as a field shows it: blank when it is missing or not a
// number, so validateSpan reports it rather than a plausible 0 being saved.
function numberOrBlank(value: unknown): NumberInput {
  return isFiniteNumber(value) ? value : '';
}

function blankForm(): RandomSpanForm {
  return {
    start: 0,
    end: 0,
    minGapS: 0,
    maxGapS: 0,
    minPos: 0,
    maxPos: 0,
    minMove: 0,
    maxMove: null,
    speed: 0,
    acceleration: 0,
  };
}

// What Save writes for a span: times on the grid and gaps in whole ms. The
// servo values are read for a servo span only; a GPIO span's are 0 / null.
export interface SavedSpan {
  time: number;
  endTime: number;
  minGapMs: number;
  maxGapMs: number;
  minPos: number;
  maxPos: number;
  minMove: number;
  maxMove: number | null;
  speed: number;
  acceleration: number;
}

export interface RandomSpanFormOptions {
  kind: SpanKind;
  // The channel's events; the dialog passes none in TEST mode.
  events: () => TimedEvent[];
  // The edited event, skipped by every check. In add mode its id isn't in
  // events yet, so it skips nothing.
  eventId: () => string;
  // Single mode's time field: the start a switch to Random takes.
  singleTime: () => NumberInput;
}

export function useRandomSpanForm(options: RandomSpanFormOptions) {
  const { kind } = options;
  const floorS = gapFloorS(kind);

  const isRandom = ref(false);
  const form = ref<RandomSpanForm>(blankForm());

  // The end a span starting at the Single time would get; null with no room,
  // or with no time to start from.
  const defaultEnd = computed(() => {
    const time = options.singleTime();
    if (!isFiniteNumber(time)) return null;
    return defaultSpanEnd(options.events(), time, floorS, options.eventId());
  });

  const randomUnavailable = computed(() => !isRandom.value && defaultEnd.value === null);

  // What Single mode's Save writes: the time on the 0.1 s grid, as the API
  // stores it, and an emptied field as 0 s, which is what the API stored.
  function singleSaveTime(): number {
    return snap(Number(options.singleTime()));
  }

  // Single mode refuses a time on or inside a span, judging what Save writes.
  const pointOverlaps = computed(() => {
    if (isRandom.value) return false;
    return findOverlap(options.events(), singleSaveTime(), null, options.eventId()) !== null;
  });

  const fields = computed<SpanFields>(() => {
    const f = form.value;
    return {
      start: asNumber(f.start),
      end: asNumber(f.end),
      minGapS: asNumber(f.minGapS),
      maxGapS: asNumber(f.maxGapS),
      minPos: asNumber(f.minPos),
      maxPos: asNumber(f.maxPos),
      minMove: asNumber(f.minMove),
      maxMove: f.maxMove === null || f.maxMove === '' ? null : f.maxMove,
      speed: asNumber(f.speed),
      acceleration: asNumber(f.acceleration),
    };
  });

  const errors = computed<SpanFieldError[]>(() =>
    isRandom.value ? validateSpan(fields.value, kind, options.events(), options.eventId()) : [],
  );

  const hint = computed<RandomSpanHint | null>(() => {
    if (!isRandom.value || errors.value.some((code) => HIDES_HINT[code])) {
      return null;
    }
    const f = fields.value;
    const lengthS = storedLengthS(f.start, f.end);
    const { min, max } = spanHintRange(lengthS, f.minGapS, f.maxGapS);
    const slow = kind === 'servo' && (isNonZero(f.speed) || isNonZero(f.acceleration));
    return { min, max, lengthS, slow };
  });

  // An existing span opens in Random with its stored values. A value that
  // is missing or not a number (only a hand edit makes one) opens blank,
  // with its error. A missing max move is no maximum, as the API reads it;
  // one that isn't a number is NaN, since a blank max move is valid. A GPIO
  // span has no servo values; its servo fields are never shown or read.
  function loadSpan(event: ScriptEvent) {
    const payload = (event.event ?? {}) as Partial<Record<keyof RandomMaestroEvent, unknown>>;
    form.value = {
      start: numberOrBlank(event.time),
      end: numberOrBlank(event.endTime),
      minGapS: msToS(payload.minGapMs),
      maxGapS: msToS(payload.maxGapMs),
      minPos: numberOrBlank(payload.minPos),
      maxPos: numberOrBlank(payload.maxPos),
      minMove: numberOrBlank(payload.minMove),
      maxMove: payload.maxMove == null ? null : storedMaxMove(payload.maxMove),
      speed: numberOrBlank(payload.speed),
      acceleration: numberOrBlank(payload.acceleration),
    };
    isRandom.value = true;
  }

  // The start chooseSingle put in the time field. Single mode doesn't touch
  // the form, so while the time field still holds it, the form is Random as
  // it was left. Null until the first switch to Single.
  let leftAt: NumberInput | null = null;

  // Switches to Random, starting at the Single time: as it was left when
  // switching back with the time unchanged, otherwise with the defaults
  // from the time. False,
  // and still Single, when there's no room, so Random can be chosen exactly
  // when its radio is enabled.
  function chooseRandom(): boolean {
    const time = options.singleTime();
    const end = defaultEnd.value;
    if (!isFiniteNumber(time) || end === null) return false;

    isRandom.value = true;
    if (time === leftAt) return true;

    const start = snap(time);
    form.value = {
      start,
      end,
      minGapS: floorS,
      maxGapS: Math.min(DEFAULT_MAX_GAP_S, storedLengthS(start, end)),
      minPos: 0,
      maxPos: 100,
      minMove: 10,
      maxMove: null,
      speed: 0,
      acceleration: 0,
    };
    return true;
  }

  // Back to Single, where Save writes a point and no random values. Returns
  // the start, for the time field. The form is kept for a switch back.
  function chooseSingle(): NumberInput {
    isRandom.value = false;
    leftAt = form.value.start;
    return leftAt;
  }

  // The span Save writes, or null unless Random holds a span with no
  // errors. The dialogs disable Save exactly when it is null, so a span Save
  // can't write never looks saveable. A GPIO span's servo fields are never
  // shown or checked, so they aren't read.
  function savedSpan(): SavedSpan | null {
    if (!isRandom.value || errors.value.length > 0) return null;
    const { start, end, minGapS, maxGapS } = form.value;
    if (
      !isFiniteNumber(start) ||
      !isFiniteNumber(end) ||
      !isFiniteNumber(minGapS) ||
      !isFiniteNumber(maxGapS)
    ) {
      return null;
    }
    const servo = servoValues();
    if (servo === null) return null;
    return {
      time: snap(start),
      endTime: snap(end),
      minGapMs: Math.round(minGapS * 1000),
      maxGapMs: Math.round(maxGapS * 1000),
      ...servo,
    };
  }

  type ServoValues = Pick<
    SavedSpan,
    'minPos' | 'maxPos' | 'minMove' | 'maxMove' | 'speed' | 'acceleration'
  >;

  function servoValues(): ServoValues | null {
    if (kind !== 'servo') {
      return { minPos: 0, maxPos: 0, minMove: 0, maxMove: null, speed: 0, acceleration: 0 };
    }
    const { minPos, maxPos, minMove, maxMove, speed, acceleration } = form.value;
    if (
      !isFiniteNumber(minPos) ||
      !isFiniteNumber(maxPos) ||
      !isFiniteNumber(minMove) ||
      !isFiniteNumber(speed) ||
      !isFiniteNumber(acceleration)
    ) {
      return null;
    }
    return {
      minPos,
      maxPos,
      minMove,
      maxMove: maxMove === '' ? null : maxMove,
      speed,
      acceleration,
    };
  }

  return {
    // Changed only through loadSpan, chooseRandom and chooseSingle.
    isRandom: readonly(isRandom),
    form,
    randomUnavailable,
    pointOverlaps,
    errors,
    hint,
    loadSpan,
    chooseRandom,
    chooseSingle,
    savedSpan,
    singleSaveTime,
  };
}

function msToS(ms: unknown): NumberInput {
  return isFiniteNumber(ms) ? ms / 1000 : '';
}

function storedMaxMove(value: unknown): number {
  return isFiniteNumber(value) ? value : NaN;
}

function isNonZero(value: number | undefined): boolean {
  return isFiniteNumber(value) && value !== 0;
}
