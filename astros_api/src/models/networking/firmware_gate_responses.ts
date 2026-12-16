import type { FirmwareBelowMinimumSkip } from '../../serial/config_sync_gate.js';

// HTTP 409 body when a run or command is refused because a controller it
// would message reports firmware below FirmwareConfig.MINIMUM_FIRMWARE_VERSION
// (T-040). `error` is its own wire code, not ConfigSyncSkipReason, though the
// values match. The Vue side reads it in astros_vue/src/utils/firmwareRefusal.ts
// (T-041), and words each `refused` entry as the Sync reply's skips.
export interface FirmwareBelowMinimumResponse {
  error: 'firmware_below_minimum';
  message: string;
  refused: FirmwareBelowMinimumSkip[];
}
