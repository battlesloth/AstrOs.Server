// Why the converter sent a random span as a buffer instead of its command
// (T-010). Wire codes in GET /api/scripts/upload's `skipped`: append only.
// The converter's warn line keeps the detail.
export enum SpanSkipReason {
  // the payload isn't an object
  SPAN_PAYLOAD_INVALID = 'SPAN_PAYLOAD_INVALID',
  // no GPIO channel, UART module or Maestro channel for the span
  SPAN_CHANNEL_NOT_FOUND = 'SPAN_CHANNEL_NOT_FOUND',
  // randomSpanProblems found a broken rule, or the GPIO channel number or
  // UART idx isn't an integer ≥ 0
  SPAN_PARAMETERS_INVALID = 'SPAN_PARAMETERS_INVALID',
  // a span on a sub-type without span support. ScriptRepository.readScriptEvents
  // drops such rows before the converter sees them, so an upload doesn't
  // report it today.
  SPAN_UNSUPPORTED_SUBTYPE = 'SPAN_UNSUPPORTED_SUBTYPE',
  // the conversion threw
  SPAN_CONVERSION_ERROR = 'SPAN_CONVERSION_ERROR',
}

export interface SkippedSpan {
  eventId: string;
  scriptChannelId: string;
  reason: SpanSkipReason;
}
