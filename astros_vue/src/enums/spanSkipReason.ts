// Mirrors astros_api/src/scripting/span_skip_reason.ts SpanSkipReason: why the
// server sent a random span as a no-op, in the upload reply's `skipped` list
// (pinned by enums/__tests__/spanSkipReason.spec.ts).
export enum SpanSkipReason {
  // the payload isn't an object
  PayloadInvalid = 'SPAN_PAYLOAD_INVALID',
  // no usable channel, fixed on the Modules page: a GPIO or Maestro channel
  // not found or disabled, no UART module, or a GPIO channel number or UART
  // idx that isn't an integer ≥ 0
  ChannelNotFound = 'SPAN_CHANNEL_NOT_FOUND',
  // a broken span rule
  ParametersInvalid = 'SPAN_PARAMETERS_INVALID',
  // a sub-type without span support
  UnsupportedSubtype = 'SPAN_UNSUPPORTED_SUBTYPE',
  // converting this span threw
  ConversionError = 'SPAN_CONVERSION_ERROR',
}
