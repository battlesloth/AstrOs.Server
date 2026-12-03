import { computed, ref } from 'vue';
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

// The hint is only shown without these: spanHintRange needs valid times
// and gaps (T-021's gate), so the two length-vs-gap codes are here too.
const TIME_AND_GAP_ERRORS: ReadonlySet<SpanFieldError> = new Set([
  SpanFieldError.StartOutOfRange,
  SpanFieldError.EndNotAfterStart,
  SpanFieldError.EndOutOfRange,
  SpanFieldError.SpanShorterThanMinGap,
  SpanFieldError.MinGapBelowFloor,
  SpanFieldError.MaxGapBelowMinGap,
  SpanFieldError.MaxGapLongerThanSpan,
]);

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
// servo values are read for a servo span only.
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
  // stores it, and an emptied field as 0 s, as the dialogs always have.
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
    if (!isRandom.value || errors.value.some((code) => TIME_AND_GAP_ERRORS.has(code))) {
      return null;
    }
    const f = fields.value;
    const lengthS = storedLengthS(f.start, f.end);
    const { min, max } = spanHintRange(lengthS, f.minGapS, f.maxGapS);
    const slow = kind === 'servo' && (isNonZero(f.speed) || isNonZero(f.acceleration));
    return { min, max, lengthS, slow };
  });

  // An existing span opens in Random with its stored values. A missing
  // payload (only a hand edit makes one) opens with errors to fix.
  function loadSpan(event: ScriptEvent) {
    const payload = (event.event ?? {}) as Partial<RandomMaestroEvent>;
    form.value = {
      start: event.time,
      end: event.endTime ?? 0,
      minGapS: msToS(payload.minGapMs),
      maxGapS: msToS(payload.maxGapMs),
      minPos: payload.minPos ?? 0,
      maxPos: payload.maxPos ?? 0,
      minMove: payload.minMove ?? 0,
      maxMove: payload.maxMove ?? null,
      speed: payload.speed ?? 0,
      acceleration: payload.acceleration ?? 0,
    };
    isRandom.value = true;
  }

  // Switches to Random with the defaults, starting at the Single time.
  // False, and still Single, when there's no room.
  function chooseRandom(): boolean {
    const time = options.singleTime();
    const end = defaultEnd.value;
    if (!isFiniteNumber(time) || end === null) return false;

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
    isRandom.value = true;
    return true;
  }

  // Back to Single, dropping the random values. Returns the start, for the
  // time field.
  function chooseSingle(): NumberInput {
    isRandom.value = false;
    return form.value.start;
  }

  // Only meaningful while errors is empty: every field is then a number.
  function savedSpan(): SavedSpan {
    const f = fields.value;
    return {
      time: snap(f.start),
      endTime: snap(f.end),
      minGapMs: Math.round(f.minGapS * 1000),
      maxGapMs: Math.round(f.maxGapS * 1000),
      minPos: f.minPos!,
      maxPos: f.maxPos!,
      minMove: f.minMove!,
      maxMove: f.maxMove ?? null,
      speed: f.speed!,
      acceleration: f.acceleration!,
    };
  }

  return {
    isRandom,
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

function msToS(ms: number | undefined): NumberInput {
  return isFiniteNumber(ms) ? ms / 1000 : '';
}

function isNonZero(value: number | undefined): boolean {
  return isFiniteNumber(value) && value !== 0;
}
