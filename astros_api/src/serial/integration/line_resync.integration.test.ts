// Integration: stray bytes on the serial line before the server's first
// message (T-048). The master collects bytes until a '\n', so without a line
// ending of our own the stray bytes are read as the start of that message.

import { appendFile } from 'fs/promises';
import { afterEach, describe, expect, it } from 'vitest';
import {
  bootIntegrationHarness,
  type IntegrationHarness,
} from '../../test_harness/integration_harness.js';
import { createKyselyConnection } from '../../dal/database.js';
import { ControllerRepository } from '../../dal/repositories/controller_repository.js';
import { LocationsRepository } from '../../dal/repositories/locations_repository.js';
import { SerialMessageType } from '../serial_message.js';

const itOnLinux = process.platform !== 'linux' ? it.skip : it;

const MASTER_MAC = '00:00:00:00:00:00';

// A message is addressed to the controllers assigned to a location.
async function assignMasterToBody(databasePath: string): Promise<void> {
  const conn = createKyselyConnection(databasePath);
  try {
    const controllers = new ControllerRepository(conn.db);
    await controllers.insertControllers([{ id: '', name: 'master', address: MASTER_MAC }]);
    const controller = await controllers.getControllerByAddress(MASTER_MAC);
    if (controller === null) throw new Error('assignMasterToBody: controller insert failed');

    const locations = new LocationsRepository(conn.db);
    const body = (await locations.getLocations()).find((l) => l.locationName === 'body');
    if (body === undefined) throw new Error('assignMasterToBody: body location not seeded');
    await conn.db
      .transaction()
      .execute((trx) => locations.setLocationController(trx, body.id, controller.id));
  } finally {
    conn.raw.close();
  }
}

describe('the first message after a boot reaches the master', () => {
  let harness: IntegrationHarness | undefined;

  afterEach(async () => {
    await harness?.dispose();
    harness = undefined;
  });

  // The clean line is the control: it passes with or without T-048.
  for (const [name, strayBytes] of [
    ['on a clean line', []],
    ['with stray bytes ahead of it', [0x00, 0xff, 0xfe]],
    ['with stray bytes that hold a line ending', [0xff, 0x0a, 0xfe]],
  ] as const) {
    itOnLinux(
      name,
      async () => {
        harness = await bootIntegrationHarness();
        await assignMasterToBody(harness.databasePath);

        // Same device the server writes to, so these reach the master first.
        await appendFile(harness.pty.serverPath, Buffer.from(strayBytes));

        // Any command would do; Panic Stop needs no script or firmware version.
        const res = await fetch(`${harness.httpBaseUrl}/api/panicStop`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${harness.authToken}` },
        });
        expect(res.status).toBe(200);

        const frame = await harness.stub.waitForFrame(
          (f) => f.type === SerialMessageType.PANIC_STOP,
          3000,
        );
        expect(frame.payload).toContain(MASTER_MAC);
        expect(harness.workerErrors).toEqual([]);
        expect(harness.pty.unexpectedExits).toEqual([]);
      },
      30_000,
    );
  }
});
