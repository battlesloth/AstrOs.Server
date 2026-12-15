import type { FirmwareBelowMinimumSkip } from '../../serial/config_sync_gate.js';

// HTTP 409 body when a run or command is refused because a controller it
// would message reports firmware below FirmwareConfig.MINIMUM_FIRMWARE_VERSION
// (T-040). `error` is its own wire code, not ConfigSyncSkipReason, though the
// values match. T-041 adds the Vue side's copy.
export interface FirmwareBelowMinimumResponse {
  error: 'firmware_below_minimum';
  message: string;
  refused: FirmwareBelowMinimumSkip[];
}
