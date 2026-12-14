import { RandomGpioEvent, RandomMaestroEvent } from '../models/index.js';

const MIN_GAP_MS = 20;
const MIN_SERVO_GAP_MS = 100;
// the Maestro's 0–255 speed range
const MAX_MOTION = 255;

function isMaestroPayload(
  payload: RandomGpioEvent | RandomMaestroEvent,
): payload is RandomMaestroEvent {
  return 'channel' in payload;
}

/**
 * The .docs/protocol.md § C rules a random span breaks, one message per rule,
 * each starting with the field it names, or [] when it breaks none. § C sets
 * no upper bound on the time fields or indices, so a value past int32
 * passes here and the firmware still rejects it. The time fields must already be rounded to whole ms.
 *
 * Pass isServo false for a GPIO span (no servo fields) and for a digital
 * Maestro span (it sends seven servo fields, accel included, all as 0, so the
 * payload's copies aren't checked). Without isServo, a payload counts as Maestro, and its
 * channel is checked, only if it has a channel key. The UART idx and the GPIO
 * channel number aren't in the payload; the converter checks those.
 */
export function randomSpanProblems(
  spanMs: number,
  payload: RandomGpioEvent | RandomMaestroEvent,
  isServo: boolean,
): string[] {
  const problems: string[] = [];
  const { minGapMs, maxGapMs } = payload;
  // isServo means a Maestro payload; a caller that passes it with a payload
  // lacking the Maestro fields gets their problems, not a silent pass
  const maestro =
    isServo || isMaestroPayload(payload) ? (payload as RandomMaestroEvent) : undefined;
  const servo = isServo ? maestro : undefined;

  const sent: Record<string, unknown> = { spanMs, minGapMs, maxGapMs };
  if (maestro !== undefined) {
    sent.channel = maestro.channel;
  }
  if (servo !== undefined) {
    const { minPos, maxPos, minMove, maxMove, minSpeed, maxSpeed } = servo;
    Object.assign(sent, { minPos, maxPos, minMove, minSpeed, maxSpeed });
    // A missing maxMove is read like null: no max, sent as 0.
    if (maxMove != null) {
      sent.maxMove = maxMove;
    }
  }
  for (const [field, value] of Object.entries(sent)) {
    if (!Number.isInteger(value)) {
      problems.push(`${field} ${value} is not an integer`);
    }
  }

  // Comparisons are negated so a NaN or missing value fails them too.
  if (maestro !== undefined && !(maestro.channel >= 0)) {
    problems.push(`channel ${maestro.channel} is below 0`);
  }
  if (!(spanMs >= minGapMs)) {
    problems.push(`spanMs ${spanMs} is shorter than minGapMs ${minGapMs}`);
  }
  if (!(maxGapMs >= minGapMs)) {
    problems.push(`maxGapMs ${maxGapMs} is below minGapMs ${minGapMs}`);
  }
  if (!(minGapMs >= MIN_GAP_MS)) {
    problems.push(`minGapMs ${minGapMs} is below ${MIN_GAP_MS}`);
  }

  if (servo === undefined) {
    return problems;
  }

  const { minPos, maxPos, minMove, maxMove, minSpeed, maxSpeed } = servo;
  const range = maxPos - minPos;

  if (!(minGapMs >= MIN_SERVO_GAP_MS)) {
    problems.push(`minGapMs ${minGapMs} is below ${MIN_SERVO_GAP_MS} for a servo span`);
  }
  if (!(minPos >= 0 && minPos < maxPos && maxPos <= 100)) {
    problems.push(`minPos ${minPos} and maxPos ${maxPos} break 0 ≤ minPos < maxPos ≤ 100`);
  }
  if (!(minMove >= 1 && minMove <= range)) {
    problems.push(`minMove ${minMove} is not between 1 and the range (${range})`);
  }
  if (maxMove != null && !(maxMove >= minMove && maxMove <= range)) {
    problems.push(`maxMove ${maxMove} is not between minMove ${minMove} and the range ${range}`);
  }
  // 0 (unlimited) only as a pair: a range from 0 would mix "unlimited" into it.
  const unlimited = minSpeed === 0 && maxSpeed === 0;
  if (!(unlimited || (minSpeed >= 1 && minSpeed <= maxSpeed && maxSpeed <= MAX_MOTION))) {
    problems.push(
      `minSpeed ${minSpeed} and maxSpeed ${maxSpeed} break minSpeed = maxSpeed = 0 or 1 ≤ minSpeed ≤ maxSpeed ≤ ${MAX_MOTION}`,
    );
  }

  return problems;
}
