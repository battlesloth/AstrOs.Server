import type { ControllerLocation } from 'src/models/control_module/controller_location.js';
import { meetsMinimum } from 'src/utility/semver.js';

// A controller the config sync left out, as the Sync reply reports it. The
// reason is a code (the Vue side maps it to a message); `location` is the
// location's name, as the WebSocket messages use it.
export interface SkippedController {
  location: string;
  controllerName: string;
  reason: 'firmware_below_minimum' | 'firmware_version_unknown';
  firmwareVersion?: string;
  minimum: string;
}

/**
 * Splits the locations a config sync would send into those whose controller
 * runs at least `minimum` and those it must skip. Firmware 1.2.x drops any
 * Maestro channel entry without exactly 7 fields and saves the string to SD,
 * so it must never receive the 8-field form. `versions` is MAC → the firmware
 * version from that controller's last POLL_ACK; the master reports the
 * sentinel MAC, which is also the seeded master controller's address.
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
        ? { ...base, reason: 'firmware_version_unknown' }
        : { ...base, reason: 'firmware_below_minimum', firmwareVersion },
    );
  }

  return { toSync, skipped };
}
