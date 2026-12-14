import { describe, it, expect } from 'vitest';
import enUS from '@/locales/enUS.json';
import { SpanFieldError } from '@/utils/spanRules';
import { SPAN_ERROR_KEYS, spanErrorKey } from '../spanMessages';

// A code without a message would show its key path in the dialog.

// The codes only validateSpan's servo rules report; the GPIO group has no
// message for them.
const SERVO_ONLY_SPAN_ERRORS: ReadonlySet<SpanFieldError> = new Set([
  SpanFieldError.PositionRangeInvalid,
  SpanFieldError.MinMoveInvalid,
  SpanFieldError.MaxMoveInvalid,
  SpanFieldError.SpeedRangeInvalid,
]);

function lookup(path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], enUS);
}

const allCodes = Object.values(SpanFieldError);

describe('span error messages', () => {
  it.each(allCodes)('the servo dialog has a message for %s', (code) => {
    const message = lookup(spanErrorKey('servo', code));
    expect(typeof message).toBe('string');
    expect(message).not.toBe('');
  });

  it.each(allCodes.filter((code) => !SERVO_ONLY_SPAN_ERRORS.has(code)))(
    'the GPIO dialog has a message for %s',
    (code) => {
      const message = lookup(spanErrorKey('gpio', code));
      expect(typeof message).toBe('string');
      expect(message).not.toBe('');
    },
  );

  it('gives each code its own key', () => {
    const keys = Object.values(SPAN_ERROR_KEYS);
    expect(new Set(keys).size).toBe(allCodes.length);
  });
});
