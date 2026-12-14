// Hard-coded firmware compatibility floor. Bumped manually when the
// server starts depending on a feature only available in newer firmware.
// Dev / RC builds of this version (e.g. 1.3.0-dev.N) are accepted by
// meetsMinimum() in src/utility/semver.ts. ApiServer.syncControllerConfig
// also passes it to partitionConfigSync (serial/config_sync_gate.ts) to gate
// config sync; the Sync warning shows this server value, from the reply. The
// run and command gate (T-040, ApiServer.refuseBelowMinimum and the servo
// test) refuses a controller reporting a version below it, and its 409 names
// this value.
//
// Mirrored on the Vue side at astros_vue/src/constants/firmware.ts so
// tooltips can show the required minimum without an extra round-trip.
// Keep both in sync.

export class FirmwareConfig {
  static readonly MINIMUM_FIRMWARE_VERSION = '1.3.0';
}
