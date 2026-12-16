// Mirrors astros_api/src/serial/config_sync_gate.ts ConfigSyncSkipReason: the
// wire codes in the Sync reply's `skipped` list and a 409's `refused` entries
// (T-040; pinned by enums/__tests__/configSyncSkipReason.spec.ts).
export enum ConfigSyncSkipReason {
  FirmwareBelowMinimum = 'firmware_below_minimum',
  FirmwareVersionUnknown = 'firmware_version_unknown',
}
