// Mirrors astros_api/src/scripting/script_upload_problem.ts ScriptUploadProblem:
// why the server refused to upload a script (T-026), in the `problems` list of
// its 422 reply (pinned by enums/__tests__/scriptUploadProblem.spec.ts).
export enum ScriptUploadProblem {
  // a point event's channel is disabled, or its module can't be found: fixed
  // on the Modules page. A deleted module's channels are ChannelNeedsRepair
  ChannelUnavailable = 'SCRIPT_CHANNEL_UNAVAILABLE',
  // a point event can't be sent as stored: fixed in the script
  EventInvalid = 'SCRIPT_EVENT_INVALID',
  // anything else (a read failure, a module with no location, an unexpected
  // error): see the server log
  ConversionFailed = 'SCRIPT_CONVERSION_FAILED',
  // a script channel deleted, or switched between servo and digital, since the
  // script was saved (or, by a hand edit, of a type the server doesn't load):
  // one per channel (T-037), fixed by opening the script (the repair wizard)
  ChannelNeedsRepair = 'SCRIPT_CHANNEL_NEEDS_REPAIR',
}

// The refusal reply's `message`.
export const SCRIPT_NOT_CONVERTED_MESSAGE = 'script_not_converted';
