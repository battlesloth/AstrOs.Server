// Mirrors astros_api/src/scripting/span_skip_reason.ts SpanSkipReason: why the
// server sent a random span as a no-op, in the upload reply's `skipped` list
// (pinned by enums/__tests__/spanSkipReason.spec.ts).
export enum SpanSkipReason {
  // the payload isn't an object
  PayloadInvalid = 'SPAN_PAYLOAD_INVALID',
  // no GPIO channel (missing or disabled), UART module or Maestro channel
  ChannelNotFound = 'SPAN_CHANNEL_NOT_FOUND',
  // a broken span rule
  ParametersInvalid = 'SPAN_PARAMETERS_INVALID',
  // a sub-type without span support
  UnsupportedSubtype = 'SPAN_UNSUPPORTED_SUBTYPE',
  // the conversion threw
  ConversionError = 'SPAN_CONVERSION_ERROR',
}
