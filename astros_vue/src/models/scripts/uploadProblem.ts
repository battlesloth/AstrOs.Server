import type { ScriptUploadProblem } from '@/enums/scriptUploadProblem';

// Why the server refused a script upload, from the `problems` list of
// GET api/scripts/upload's 422 reply (T-026). Mirrors astros_api's
// `UploadProblem` (scripting/script_upload_problem.ts).
// composables/useUploadRefusal groups the list by `code`; a code from a newer
// server gets the general text.
export interface UploadProblem {
  code: ScriptUploadProblem;
  // null when the problem isn't one event's (a whole channel, a read failure)
  eventId: string | null;
  // the script channel's id, not its module channel's; null when the problem
  // isn't one channel's
  scriptChannelId: string | null;
}
