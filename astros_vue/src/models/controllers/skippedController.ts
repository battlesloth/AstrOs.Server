import type { ConfigSyncSkipReason } from '@/enums/configSyncSkipReason';

interface SkippedControllerBase {
  location: string;
  controllerName: string;
  minimum: string;
}

// A controller the server's config sync left out, from the `skipped` list of
// GET api/locations/syncconfig; also an entry in the `refused` list of a run
// or command's 409 `firmware_below_minimum` (T-040), always
// FirmwareBelowMinimum there. Mirrors astros_api's `SkippedController`
// (serial/config_sync_gate.ts); utils/firmwareRefusal.ts
// `skippedControllerMessage` maps each reason to a message. `firmwareVersion`
// is there exactly when the version is known and too old.
export type SkippedController =
  | (SkippedControllerBase & {
      reason: ConfigSyncSkipReason.FirmwareBelowMinimum;
      firmwareVersion: string;
    })
  | (SkippedControllerBase & {
      reason: ConfigSyncSkipReason.FirmwareVersionUnknown;
      firmwareVersion?: never;
    });
