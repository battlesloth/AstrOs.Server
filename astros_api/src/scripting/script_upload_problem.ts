// Why the server refused to upload a script (T-026): a script plays whole or
// not at all, so any point event that can't be converted refuses the upload
// and nothing is posted to the controllers. Wire codes in
// GET /api/scripts/upload's 422 reply: append only. The converter's warn or
// error line keeps the detail.
export enum ScriptUploadProblem {
  // a point event's GPIO channel is missing or disabled; no UART or I2C module
  // is found for its channel (in practice the event's type doesn't match its
  // channel's module); or a script channel's module can't be found. A module
  // deleted on the Modules page usually takes its channel rows with it, and
  // getScript then throws, so it is ConversionFailed (1.4.0 plans its own code)
  ChannelUnavailable = 'SCRIPT_CHANNEL_UNAVAILABLE',
  // a point event can't be sent as stored: a Maestro position that isn't a
  // finite number, a Maestro channel still below 0, or a sub-type or module
  // type the converter has no case for
  EventInvalid = 'SCRIPT_EVENT_INVALID',
  // anything else: the script, its channels or its modules couldn't be read,
  // a module has no location id, or the conversion threw
  ConversionFailed = 'SCRIPT_CONVERSION_FAILED',
}

// The 422 reply's `message`.
export const SCRIPT_NOT_CONVERTED_MESSAGE = 'script_not_converted';

export interface UploadProblem {
  code: ScriptUploadProblem;
  // null where the problem isn't one event's (a channel-level problem, a read
  // failure, an unexpected throw)
  eventId: string | null;
  // the script channel's id (script_events.script_channel_id); null where the
  // problem isn't one channel's
  scriptChannelId: string | null;
}
