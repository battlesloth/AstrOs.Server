import type { ControllerLocation } from 'src/models/control_module/controller_location.js';
import { meetsMinimum } from 'src/utility/semver.js';

// Why config sync skipped a controller. The values are the wire codes in the
// Sync reply (pinned, lowercase); the Vue side mirrors them in
// astros_vue/src/enums/configSyncSkipReason.ts and maps each to a message.
export enum ConfigSyncSkipReason {
  FirmwareBelowMinimum = 'firmware_below_minimum',
  FirmwareVersionUnknown = 'firmware_version_unknown',
}

interface SkippedControllerBase {
  // The location's name ('body' | 'core' | 'dome'), as the WebSocket messages use it.
  location: string;
  controllerName: string;
  minimum: string;
}

// A controller the config sync left out, as the Sync reply reports it.
// `firmwareVersion` is there exactly when the version is known and too old;
// an unparseable version also lands here (meetsMinimum fails closed).
export type SkippedController =
  | (SkippedControllerBase & {
      reason: ConfigSyncSkipReason.FirmwareBelowMinimum;
      firmwareVersion: string;
    })
  | (SkippedControllerBase & {
      reason: ConfigSyncSkipReason.FirmwareVersionUnknown;
      firmwareVersion?: never;
    });

/**
 * Splits the locations a config sync would send into those whose controller
 * runs at least `minimum` and those it must skip. Firmware 1.2.x saves the
 * DEPLOY_CONFIG string to SD and then drops every Maestro channel entry
 * without exactly 7 fields, so it must never receive the 8-field form.
 * `versions` is MAC → the firmware version from that controller's last
 * POLL_ACK; the master reports the sentinel MAC, which is also the seeded
 * master controller's address. createConfigSync's only caller passes it
 * `toSync` from here.
 */
export function partitionConfigSync(
  locations: ControllerLocation[],
  versions: ReadonlyMap<string, string>,
  minimum: string,
): { toSync: ControllerLocation[]; skipped: SkippedController[] } {
  const toSync: ControllerLocation[] = [];
  const skipped: SkippedController[] = [];

  for (const location of locations) {
    const firmwareVersion = versions.get(location.controller.address);
    if (firmwareVersion !== undefined && meetsMinimum(firmwareVersion, minimum)) {
      toSync.push(location);
      continue;
    }
    const base = {
      location: location.locationName,
      controllerName: location.controller.name,
      minimum,
    };
    skipped.push(
      firmwareVersion === undefined
        ? { ...base, reason: ConfigSyncSkipReason.FirmwareVersionUnknown }
        : { ...base, reason: ConfigSyncSkipReason.FirmwareBelowMinimum, firmwareVersion },
    );
  }

  return { toSync, skipped };
}
