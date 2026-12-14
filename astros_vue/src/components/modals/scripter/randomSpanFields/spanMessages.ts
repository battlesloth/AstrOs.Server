import { SpanFieldError, type SpanKind } from '@/utils/spanRules';
import { assertNever } from '@/utils/assertNever';

// The i18n group of the dialog a kind of span is edited in: a servo span in
// the servo dialog, a GPIO or Maestro digital span in the GPIO dialog.
export function spanGroupKey(kind: SpanKind): 'modals.servo_event' | 'modals.gpio_event' {
  switch (kind) {
    case 'servo':
      return 'modals.servo_event';
    case 'gpio':
      return 'modals.gpio_event';
    default:
      return assertNever(kind);
  }
}

// Each code's key under the group's span_errors. Single mode's overlap
// error reuses OVERLAPS_EVENT's.
export const SPAN_ERROR_KEYS: Record<SpanFieldError, string> = {
  [SpanFieldError.StartOutOfRange]: 'start_out_of_range',
  [SpanFieldError.EndNotAfterStart]: 'end_not_after_start',
  [SpanFieldError.EndOutOfRange]: 'end_out_of_range',
  [SpanFieldError.SpanShorterThanMinGap]: 'span_shorter_than_min_gap',
  [SpanFieldError.MinGapBelowFloor]: 'min_gap_below_floor',
  [SpanFieldError.MaxGapBelowMinGap]: 'max_gap_below_min_gap',
  [SpanFieldError.MaxGapLongerThanSpan]: 'max_gap_longer_than_span',
  [SpanFieldError.PositionRangeInvalid]: 'position_range_invalid',
  [SpanFieldError.MinMoveInvalid]: 'min_move_invalid',
  [SpanFieldError.MaxMoveInvalid]: 'max_move_invalid',
  [SpanFieldError.SpeedRangeInvalid]: 'speed_range_invalid',
  [SpanFieldError.OverlapsEvent]: 'overlaps_event',
};

export function spanErrorKey(kind: SpanKind, code: SpanFieldError): string {
  return `${spanGroupKey(kind)}.span_errors.${SPAN_ERROR_KEYS[code]}`;
}
