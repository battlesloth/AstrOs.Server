import type { ControllerLocation } from 'src/models/control_module/controller_location.js';
import { meetsMinimum } from 'src/utility/semver.js';

// Why config sync skipped a controller, or a run or command refused one
// (T-040, FirmwareBelowMinimum only). The values are the wire codes in the
// Sync reply and the 409's `refused` entries (pinned, lowercase); the Vue side
// mirrors them in astros_vue/src/enums/configSyncSkipReason.ts and maps each
// to a message.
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

// A controller the config sync left out, as the Sync reply reports it; also
// a `refused` entry in a run or command's 409 (T-040).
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
 * POLL_ACK, only if it arrived within the freshness window
 * (freshFirmwareVersions); the master reports the sentinel MAC, which is also
 * the seeded master controller's address. createConfigSync's only caller passes it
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

// The only SkippedController a run or command refuses (T-040): the version
// is known and below the minimum.
export type FirmwareBelowMinimumSkip = Extract<
  SkippedController,
  { reason: ConfigSyncSkipReason.FirmwareBelowMinimum }
>;

/**
 * The run and command gate's rule (T-040): returns `firmwareVersion` when it
 * is known and below `minimum`, otherwise undefined. A missing version is not
 * below it; an unparseable one is (meetsMinimum fails closed).
 */
export function belowMinimumVersion(
  firmwareVersion: string | undefined,
  minimum: string,
): string | undefined {
  return firmwareVersion !== undefined && !meetsMinimum(firmwareVersion, minimum)
    ? firmwareVersion
    : undefined;
}

/**
 * The controllers a run or a command must not reach (T-040): those whose
 * version is known and below `minimum`. Firmware 1.2.x can't read the 8-field
 * Maestro config a 1.3.0 server synced to it, so every Maestro command drives
 * its channel to 500 µs. Unlike partitionConfigSync, a controller with no
 * version is not refused, or every run would stop while any board is
 * unplugged: an offline board's messages go nowhere. That also lets through
 * an online board on firmware older than 1.2.0, which reports no version.
 * A version below the minimum outlives a POLL_NAK or a lost serial link
 * (ApiServer.forgetFirmwareUnlessBelowMinimum), since the board may still be reachable.
 * `versions` is freshFirmwareVersions' map, as for config sync. A location
 * with no controller address is skipped.
 */
export function belowMinimumControllers(
  locations: ControllerLocation[],
  versions: ReadonlyMap<string, string>,
  minimum: string,
): FirmwareBelowMinimumSkip[] {
  const refused: FirmwareBelowMinimumSkip[] = [];
  for (const location of locations) {
    const address = location.controller.address;
    if (address === '') {
      continue;
    }
    const firmwareVersion = belowMinimumVersion(versions.get(address), minimum);
    if (firmwareVersion === undefined) {
      continue;
    }
    refused.push({
      location: location.locationName,
      controllerName: location.controller.name,
      minimum,
      reason: ConfigSyncSkipReason.FirmwareBelowMinimum,
      firmwareVersion,
    });
  }
  return refused;
}

// A firmware version from a POLL_ACK, and when the server received it
// (Date.now(), ms).
export interface ReportedFirmware {
  version: string;
  receivedAt: number;
}

/**
 * MAC → version for the controllers that reported within the last `maxAgeMs`,
 * using the watchdog's DOWN rule: older than the timeout is stale, exactly at
 * it is not. A master that stops polling (discovery mode, or a hang) sends no
 * POLL_NAK, and the watchdog never tracks a controller with no location, so
 * age is the one signal that covers every controller. A version stamped after
 * `now` (the wall clock stepped back) is stale too, and the next POLL_ACK
 * (about 4 s) re-stamps it. A stale version counts as unknown, so the two
 * gates fail in opposite directions: config sync refuses the controller, the
 * run and command gate (T-040) lets it through.
 */
export function freshFirmwareVersions(
  reports: ReadonlyMap<string, ReportedFirmware>,
  now: number,
  maxAgeMs: number,
): Map<string, string> {
  const fresh = new Map<string, string>();
  for (const [address, report] of reports) {
    const age = now - report.receivedAt;
    if (age >= 0 && age <= maxAgeMs) {
      fresh.set(address, report.version);
    }
  }
  return fresh;
}
