// A controller the server's config sync left out, from the `skipped` list of
// GET api/locations/syncconfig. Mirrors astros_api's `SkippedController`
// (serial/config_sync_gate.ts); `reason` is a code, mapped to a message here.
export interface SkippedController {
  location: string;
  controllerName: string;
  reason: 'firmware_below_minimum' | 'firmware_version_unknown';
  firmwareVersion?: string;
  minimum: string;
}
