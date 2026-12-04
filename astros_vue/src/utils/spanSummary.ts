import { ModuleSubType } from '@/enums';
import type { RandomGpioEvent, RandomMaestroEvent, ScriptEvent } from '@/models';

// The text on a random span's bar (T-023; spec
// .docs/specs/20261022-0748-random-span-events-design.md § The bar).

// vue-i18n's t, narrowed to the one form used here.
export type Translate = (key: string, named: Record<string, unknown>) => string;

const KEYS = 'scripter_view.span_summary';
const UNKNOWN = '?';

// Either payload, its fields unchecked: a hand edit can store anything.
type SpanPayload = Partial<Record<keyof RandomMaestroEvent | keyof RandomGpioEvent, unknown>>;

// The kind comes from the event: an ESP GPIO span toggles, and a Maestro
// span is a servo span only when its payload's isServo is true; a digital
// one, or one with no isServo, toggles like a GPIO span. isServo is a copy,
// which the API rewrites from the channel's current setting on every save;
// the upload converts by that setting itself (script_converter).
export function spanSummary(event: ScriptEvent, t: Translate): string {
  const payload = (event.event ?? {}) as SpanPayload;
  switch (event.moduleSubType) {
    case ModuleSubType.GENERIC_GPIO:
      return gpioSummary(payload, t);
    case ModuleSubType.MAESTRO:
      return payload.isServo === true ? servoSummary(payload, t) : gpioSummary(payload, t);
    default:
      return t(`${KEYS}.other`, {});
  }
}

function gpioSummary(payload: SpanPayload, t: Translate): string {
  return t(`${KEYS}.gpio`, gapRange(payload.minGapMs, payload.maxGapMs));
}

function servoSummary(payload: SpanPayload, t: Translate): string {
  const values = {
    ...gapRange(payload.minGapMs, payload.maxGapMs),
    minPos: formatNumber(payload.minPos),
    maxPos: formatNumber(payload.maxPos),
    minMove: formatNumber(payload.minMove),
  };
  // A missing max move is no maximum, as the API reads it.
  if (payload.maxMove == null) {
    return t(`${KEYS}.servo_no_max_move`, values);
  }
  return t(`${KEYS}.servo`, { ...values, maxMove: formatNumber(payload.maxMove) });
}

// Gaps are stored in whole ms and shown in seconds. Both ends of the range
// share the fewest decimals, from 1 to 3, that show each of them exactly, so
// a range reads "0.4–2.0" or "0.05–0.40". A gap that isn't whole ms (only a
// hand edit makes one) is judged as the whole ms the API sends.
function gapRange(minMs: unknown, maxMs: unknown): { minGap: string; maxGap: string } {
  const min = wholeMs(minMs);
  const max = wholeMs(maxMs);
  const decimals = Math.max(decimalsFor(min), decimalsFor(max));
  return { minGap: formatSeconds(min, decimals), maxGap: formatSeconds(max, decimals) };
}

function wholeMs(ms: unknown): unknown {
  return isFiniteNumber(ms) ? Math.round(ms) : ms;
}

function decimalsFor(ms: unknown): number {
  if (!isFiniteNumber(ms) || ms % 100 === 0) return 1;
  return ms % 10 === 0 ? 2 : 3;
}

function formatSeconds(ms: unknown, decimals: number): string {
  return isFiniteNumber(ms) ? (ms / 1000).toFixed(decimals) : UNKNOWN;
}

function formatNumber(value: unknown): string {
  return isFiniteNumber(value) ? String(value) : UNKNOWN;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}
