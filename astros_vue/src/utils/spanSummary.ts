import { ScriptChannelType } from '@/enums';
import type { RandomGpioEvent, RandomMaestroEvent, ScriptEvent } from '@/models';

// The text on a random span's bar (T-023; spec
// .docs/specs/20261022-0748-random-span-events-design.md § The bar).

// vue-i18n's t, narrowed to the one form used here.
export type Translate = (key: string, named: Record<string, unknown>) => string;

const KEYS = 'scripter_view.span_summary';
const UNKNOWN = '?';

// Either payload, its fields unchecked: a hand edit can store anything.
type SpanPayload = Partial<Record<keyof RandomMaestroEvent | keyof RandomGpioEvent, unknown>>;

// The kind comes from the span's lane (channelType), as the bar's icon and
// band do, so a bar shows one kind (Jeff, 2026-12-05): a servo lane's span
// moves a servo, and a GPIO lane's (an ESP GPIO or Maestro digital channel)
// toggles. The payload's isServo is a copy the API rewrites from the Maestro
// channel's current setting on save, so it is left out.
export function spanSummary(
  event: ScriptEvent,
  channelType: ScriptChannelType,
  t: Translate,
): string {
  const payload = (event.event ?? {}) as SpanPayload;
  switch (channelType) {
    case ScriptChannelType.SERVO:
      return servoSummary(payload, t);
    case ScriptChannelType.GPIO:
      return gpioSummary(payload, t);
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
    speed: speedText(payload.minSpeed, payload.maxSpeed, t),
  };
  // A missing max move is no maximum, as the API reads it.
  if (payload.maxMove == null) {
    return t(`${KEYS}.servo_no_max_move`, values);
  }
  return t(`${KEYS}.servo`, { ...values, maxMove: formatNumber(payload.maxMove) });
}

// 0 and 0 is unlimited (T-032), the dialog's word for it; one speed is shown
// once.
function speedText(min: unknown, max: unknown, t: Translate): string {
  if (min === 0 && max === 0) return t(`${KEYS}.speed_unlimited`, {});
  const minSpeed = formatNumber(min);
  if (isFiniteNumber(min) && min === max) return minSpeed;
  return t(`${KEYS}.speed_range`, { minSpeed, maxSpeed: formatNumber(max) });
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
