import os from 'node:os';
import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Run once in the main process before any worker thread spawns. Builds
    // dist/ if stale so the integration harness's spawned serial Worker
    // can load its `.js`-style imports (tsx's loader doesn't propagate to
    // Worker threads). See src/test_harness/global_setup.ts for the full
    // rationale + the race condition that motivated centralizing this here
    // rather than running it per-harness-boot.
    globalSetup: ['./src/test_harness/global_setup.ts'],
    env: {
      // Every ApiServer boot sweeps the firmware upload store's staging/
      // dir. Tests that boot without a firmwareCachePath would otherwise
      // sweep the developer's real ~/.config/astrosserver/firmware-cache.
      FIRMWARE_CACHE_PATH: path.join(os.tmpdir(), 'astros-api-vitest-firmware-cache'),
    },
  },
});
