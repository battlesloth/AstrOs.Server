// Why the converter sent a random span as a buffer instead of its command
// (T-010). Wire codes in GET /api/scripts/upload's `skipped`: append only.
// The converter's warn line keeps the detail.
export enum SpanSkipReason {
  // the payload isn't an object
  PayloadInvalid = 'SPAN_PAYLOAD_INVALID',
  // no usable channel, fixed on the Modules page: no GPIO channel (not found,
  // or disabled: getGpioChannelMap holds enabled channels only), UART module or
  // Maestro channel; a disabled Maestro channel; or a GPIO channel number or
  // UART idx that isn't an integer ≥ 0
  ChannelNotFound = 'SPAN_CHANNEL_NOT_FOUND',
  // randomSpanProblems found a broken rule
  ParametersInvalid = 'SPAN_PARAMETERS_INVALID',
  // a span on a sub-type without span support. ScriptRepository.readScriptEvents
  // drops such rows, and spans whose sub-type isn't their channel's, before the
  // converter sees them, so an upload doesn't report it today.
  UnsupportedSubtype = 'SPAN_UNSUPPORTED_SUBTYPE',
  // converting this span threw (caught per span; a throw elsewhere in
  // convertScript refuses the upload, T-026, and reports no spans)
  ConversionError = 'SPAN_CONVERSION_ERROR',
}

export interface SkippedSpan {
  eventId: string;
  // the script channel's id (script_events.script_channel_id), not its
  // module channel's
  scriptChannelId: string;
  reason: SpanSkipReason;
}
