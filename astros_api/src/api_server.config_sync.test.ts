import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { ApiServer } from './api_server.js';
import { getDb } from './dal/database.js';
import { ControllerRepository } from './dal/repositories/controller_repository.js';
import { LocationsRepository } from './dal/repositories/locations_repository.js';
import {
  SerialWorkerResponseType,
  type PollNakResponse,
  type PollResponse,
} from './serial/serial_worker_response.js';
import { SerialMessageType } from './serial/serial_message.js';
import { MASTER_POLL_ADDRESS } from './firmware/post_deploy_heartbeat.js';
// The specifier api_server.ts imports the logger by (CLAUDE.md Vitest gotchas).
import { logger } from './logger.js';

const DOME_MAC = 'AA:BB:CC:DD:EE:31';
const CORE_MAC = 'AA:BB:CC:DD:EE:32';

function pollNak(address: string, name: string): PollNakResponse {
  return { type: SerialWorkerResponseType.POLL_NAK, controller: { address, name } };
}

// Omitting firmwareVersion is what handlePollAck produces for a POLL_ACK
// without one (it never sends '').
function pollAck(address: string, name: string, firmwareVersion?: string): PollResponse {
  return {
    type: SerialWorkerResponseType.POLL,
    controller: {
      id: '',
      name,
      address,
      fingerprint: '',
      variant: '',
      ...(firmwareVersion === undefined ? {} : { firmwareVersion }),
    },
  };
}

function mockRes() {
  const res: { status: Mock; json: Mock } = { status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  return res;
}

// The gate on GET /api/locations/syncconfig (T-014): body is seeded with the
// master (the sentinel MAC); dome gets a padawan here; core has no controller.
describe('ApiServer config sync gate', () => {
  let server: ApiServer;
  let postMessage: Mock;

  beforeEach(async () => {
    server = await ApiServer.bootstrap({
      configOverrides: {
        apiPort: 0,
        websocketPort: 0,
        jwtKey: 'sync-gate-test-key',
        skipSerialSetup: true,
      },
    });
    const db = getDb();
    const controllers = new ControllerRepository(db);
    await controllers.insertControllers([{ id: '', name: 'dome-ctl', address: DOME_MAC }]);
    const domeController = await controllers.getControllerByAddress(DOME_MAC);
    if (domeController === null) throw new Error('seed failed: dome controller not inserted');
    const locations = new LocationsRepository(db);
    const dome = (await locations.getLocations()).find((l) => l.locationName === 'dome');
    if (dome === undefined) throw new Error('seed failed: dome location missing');
    await db
      .transaction()
      .execute((trx) => locations.setLocationController(trx, dome.id, domeController.id));

    vi.spyOn(
      server as unknown as { updateClients: (m: unknown) => void },
      'updateClients',
    ).mockImplementation(() => undefined);
    postMessage = vi.fn();
    // terminate: shutdown() calls it.
    (server as unknown as { serialWorker: { postMessage: Mock; terminate: Mock } }).serialWorker = {
      postMessage,
      terminate: vi.fn(),
    };
  });

  afterEach(async () => {
    await server?.shutdown();
    vi.restoreAllMocks();
  });

  // Driven directly: the serial port handlers aren't set up under skipSerialSetup.
  const internals = () => server as unknown as { handleSerialLinkLost: () => void };

  async function sync() {
    const res = mockRes();
    await (
      server as unknown as {
        syncControllerConfig: (req: unknown, res: unknown, next: unknown) => Promise<void>;
      }
    ).syncControllerConfig({}, res, vi.fn());
    return res;
  }

  function deployedAddresses(): string[] {
    expect(postMessage).toHaveBeenCalledTimes(1);
    const [msg] = postMessage.mock.calls[0];
    expect(msg.type).toBe(SerialMessageType.DEPLOY_CONFIG);
    return msg.data.configs.map((c: { address: string }) => c.address);
  }

  it('sends nothing and reports every controller when none has reported a version', async () => {
    const res = await sync();

    expect(postMessage).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(200);
    const reply = res.json.mock.calls[0][0];
    expect(reply.message).toBe('success');
    expect(reply.skipped).toHaveLength(2);
    expect(reply.skipped).toEqual(
      expect.arrayContaining([
        {
          location: 'dome',
          controllerName: 'dome-ctl',
          reason: 'firmware_version_unknown',
          minimum: '1.3.0',
        },
        {
          location: 'body',
          controllerName: 'master',
          reason: 'firmware_version_unknown',
          minimum: '1.3.0',
        },
      ]),
    );
  });

  it('sends only the controllers at the minimum, and reports the rest', async () => {
    await server.handlePollResponse(pollAck(MASTER_POLL_ADDRESS, 'master', '1.3.0'));
    await server.handlePollResponse(pollAck(DOME_MAC, 'dome-ctl', '1.2.2'));

    const res = await sync();

    expect(deployedAddresses()).toEqual([MASTER_POLL_ADDRESS]);
    expect(res.json).toHaveBeenCalledWith({
      message: 'success',
      skipped: [
        {
          location: 'dome',
          controllerName: 'dome-ctl',
          reason: 'firmware_below_minimum',
          firmwareVersion: '1.2.2',
          minimum: '1.3.0',
        },
      ],
    });
  });

  it('sends every controller once all report the minimum', async () => {
    await server.handlePollResponse(pollAck(MASTER_POLL_ADDRESS, 'master', '1.3.0-dev.4'));
    await server.handlePollResponse(pollAck(DOME_MAC, 'dome-ctl', '1.3.0'));

    const res = await sync();

    expect(deployedAddresses().sort()).toEqual([MASTER_POLL_ADDRESS, DOME_MAC].sort());
    expect(res.json).toHaveBeenCalledWith({ message: 'success', skipped: [] });
  });

  // Firmware 1.2.0+ always reports its version, so a POLL_ACK without one
  // means older firmware (e.g. re-flashed while the API runs): the version
  // an earlier poll reported must not keep letting sync through.
  it('forgets a known version when a later poll reports none', async () => {
    await server.handlePollResponse(pollAck(DOME_MAC, 'dome-ctl', '1.3.0'));
    await server.handlePollResponse(pollAck(MASTER_POLL_ADDRESS, 'master', '1.3.0'));
    await server.handlePollResponse(pollAck(DOME_MAC, 'dome-ctl'));

    const res = await sync();

    expect(deployedAddresses()).toEqual([MASTER_POLL_ADDRESS]);
    expect(res.json).toHaveBeenCalledWith({
      message: 'success',
      skipped: [
        {
          location: 'dome',
          controllerName: 'dome-ctl',
          reason: 'firmware_version_unknown',
          minimum: '1.3.0',
        },
      ],
    });
  });

  it('logs each skip at info, with location, controller, reason, version and minimum', async () => {
    const info = vi.spyOn(logger, 'info');
    await server.handlePollResponse(pollAck(DOME_MAC, 'dome-ctl', '1.2.2'));

    await sync();

    const lines = info.mock.calls.map((call) => String(call[0]));
    expect(lines).toContain(
      'config sync: skipping dome (dome-ctl): firmware_below_minimum, firmware 1.2.2, minimum 1.3.0',
    );
    expect(lines).toContain(
      'config sync: skipping body (master): firmware_version_unknown, firmware unknown, minimum 1.3.0',
    );
  });

  // The real seed gives body's controller the sentinel MAC the master reports.
  it("gates body by the master's sentinel-MAC POLL_ACK (real seed)", async () => {
    await server.handlePollResponse(pollAck(MASTER_POLL_ADDRESS, 'master', '1.2.2'));
    await server.handlePollResponse(pollAck(DOME_MAC, 'dome-ctl', '1.3.0'));

    const res = await sync();

    expect(deployedAddresses()).toEqual([DOME_MAC]);
    expect(res.json.mock.calls[0][0].skipped).toEqual([
      {
        location: 'body',
        controllerName: 'master',
        reason: 'firmware_below_minimum',
        firmwareVersion: '1.2.2',
        minimum: '1.3.0',
      },
    ]);
  });

  // handlePollResponse stops before recordAck for a controller with no
  // location (the lookup throws, and is caught); the version must already be
  // cached, so assigning it and syncing works at once.
  it('caches the version of a controller polled before it has a location', async () => {
    const db = getDb();
    const controllers = new ControllerRepository(db);
    await controllers.insertControllers([{ id: '', name: 'core-ctl', address: CORE_MAC }]);
    await server.handlePollResponse(pollAck(CORE_MAC, 'core-ctl', '1.3.0'));

    const coreController = await controllers.getControllerByAddress(CORE_MAC);
    if (coreController === null) throw new Error('seed failed: core controller not inserted');
    const locations = new LocationsRepository(db);
    const core = (await locations.getLocations()).find((l) => l.locationName === 'core');
    if (core === undefined) throw new Error('seed failed: core location missing');
    await db
      .transaction()
      .execute((trx) => locations.setLocationController(trx, core.id, coreController.id));

    await sync();

    expect(deployedAddresses()).toEqual([CORE_MAC]);
  });

  // The POLL_NAK delete runs before the location lookup, which an unassigned
  // controller never passes, so the master losing it forgets its version at
  // once: assigning it and syncing right away (well inside the 10 s window)
  // doesn't sync on the stale version.
  it('forgets an unassigned controller the master reports unreachable', async () => {
    const db = getDb();
    const controllers = new ControllerRepository(db);
    await controllers.insertControllers([{ id: '', name: 'core-ctl', address: CORE_MAC }]);
    await server.handlePollResponse(pollAck(MASTER_POLL_ADDRESS, 'master', '1.3.0'));
    await server.handlePollResponse(pollAck(CORE_MAC, 'core-ctl', '1.3.0'));
    await server.handlePollNak(pollNak(CORE_MAC, 'core-ctl'));

    const coreController = await controllers.getControllerByAddress(CORE_MAC);
    if (coreController === null) throw new Error('seed failed: core controller not inserted');
    const locations = new LocationsRepository(db);
    const core = (await locations.getLocations()).find((l) => l.locationName === 'core');
    if (core === undefined) throw new Error('seed failed: core location missing');
    await db
      .transaction()
      .execute((trx) => locations.setLocationController(trx, core.id, coreController.id));

    const res = await sync();

    expect(deployedAddresses()).toEqual([MASTER_POLL_ADDRESS]);
    const skipped = res.json.mock.calls[0][0].skipped;
    expect(skipped).toHaveLength(2);
    expect(skipped).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ location: 'core', reason: 'firmware_version_unknown' }),
        expect.objectContaining({ location: 'dome', reason: 'firmware_version_unknown' }),
      ]),
    );
  });

  // No POLL_NAK and no watchdog entry: a master in discovery mode stops
  // polling (and NAKing) altogether. Age alone retires the version, so
  // assigning the controller later doesn't sync on it. At the sync, the
  // master's version is exactly 10 000 ms old (fresh) and core's 10 001 ms
  // (stale), which pins the window to STATUS_STALE_TIMEOUT_MS.
  it('skips an unassigned controller whose version is older than the timeout', async () => {
    const db = getDb();
    const controllers = new ControllerRepository(db);
    await controllers.insertControllers([{ id: '', name: 'core-ctl', address: CORE_MAC }]);
    const t0 = 1_800_000_000_000;
    const now = vi.spyOn(Date, 'now').mockReturnValue(t0);
    await server.handlePollResponse(pollAck(CORE_MAC, 'core-ctl', '1.3.0'));
    now.mockReturnValue(t0 + 1);
    await server.handlePollResponse(pollAck(MASTER_POLL_ADDRESS, 'master', '1.3.0'));

    const coreController = await controllers.getControllerByAddress(CORE_MAC);
    if (coreController === null) throw new Error('seed failed: core controller not inserted');
    const locations = new LocationsRepository(db);
    const core = (await locations.getLocations()).find((l) => l.locationName === 'core');
    if (core === undefined) throw new Error('seed failed: core location missing');
    await db
      .transaction()
      .execute((trx) => locations.setLocationController(trx, core.id, coreController.id));
    now.mockReturnValue(t0 + 10_001);

    const res = await sync();

    expect(deployedAddresses()).toEqual([MASTER_POLL_ADDRESS]);
    expect(res.json.mock.calls[0][0].skipped).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ location: 'core', reason: 'firmware_version_unknown' }),
      ]),
    );
  });

  // A controller the server can't reach is skipped as unknown ("check that
  // it's connected"), not sent a config that times out.
  it('forgets a controller at the minimum the master reports unreachable (POLL_NAK)', async () => {
    await server.handlePollResponse(pollAck(MASTER_POLL_ADDRESS, 'master', '1.3.0'));
    await server.handlePollResponse(pollAck(DOME_MAC, 'dome-ctl', '1.3.0'));
    await server.handlePollNak(pollNak(DOME_MAC, 'dome-ctl'));

    const res = await sync();

    expect(deployedAddresses()).toEqual([MASTER_POLL_ADDRESS]);
    expect(res.json.mock.calls[0][0].skipped).toEqual([
      expect.objectContaining({ location: 'dome', reason: 'firmware_version_unknown' }),
    ]);
  });

  // Before the flash-lock return: a padawan NAKed while it's being flashed
  // must not keep a version at or above the minimum it reported before the
  // flash.
  it('forgets a NAKed controller at the minimum even while a flash job holds the lock', async () => {
    await server.handlePollResponse(pollAck(MASTER_POLL_ADDRESS, 'master', '1.3.0'));
    await server.handlePollResponse(pollAck(DOME_MAC, 'dome-ctl', '1.3.0'));
    const holder = server as unknown as { flashOrchestrator?: { getCurrentJob: () => unknown } };
    holder.flashOrchestrator = { getCurrentJob: () => ({ id: 'flash-job' }) };
    await server.handlePollNak(pollNak(DOME_MAC, 'dome-ctl'));
    holder.flashOrchestrator = undefined;

    const res = await sync();

    expect(deployedAddresses()).toEqual([MASTER_POLL_ADDRESS]);
    expect(res.json.mock.calls[0][0].skipped).toEqual([
      expect.objectContaining({ location: 'dome', reason: 'firmware_version_unknown' }),
    ]);
  });

  // A version counts only if its POLL_ACK came within the watchdog timeout
  // (10 s): dome last ACKed 12 s before the sync, the master 4 s before.
  it('skips a controller silent longer than the watchdog timeout', async () => {
    const t0 = 1_800_000_000_000;
    const now = vi.spyOn(Date, 'now').mockReturnValue(t0);
    await server.handlePollResponse(pollAck(DOME_MAC, 'dome-ctl', '1.3.0'));
    now.mockReturnValue(t0 + 8_000);
    await server.handlePollResponse(pollAck(MASTER_POLL_ADDRESS, 'master', '1.3.0'));
    now.mockReturnValue(t0 + 12_000);

    const res = await sync();

    expect(deployedAddresses()).toEqual([MASTER_POLL_ADDRESS]);
    expect(res.json.mock.calls[0][0].skipped).toEqual([
      expect.objectContaining({ location: 'dome', reason: 'firmware_version_unknown' }),
    ]);
  });

  it('forgets every controller at the minimum when the serial link is lost', async () => {
    await server.handlePollResponse(pollAck(MASTER_POLL_ADDRESS, 'master', '1.3.0'));
    await server.handlePollResponse(pollAck(DOME_MAC, 'dome-ctl', '1.3.0'));
    internals().handleSerialLinkLost();

    const res = await sync();

    expect(postMessage).not.toHaveBeenCalled();
    expect(res.json.mock.calls[0][0].skipped).toHaveLength(2);
  });
  // T-040: a POLL_NAK keeps a version below the minimum (for the run gate),
  // so sync still skips the board, now naming its version rather than
  // "check that it's connected".
  it('skips a NAKed controller below the minimum as firmware_below_minimum', async () => {
    await server.handlePollResponse(pollAck(MASTER_POLL_ADDRESS, 'master', '1.3.0'));
    await server.handlePollResponse(pollAck(DOME_MAC, 'dome-ctl', '1.2.2'));
    await server.handlePollNak(pollNak(DOME_MAC, 'dome-ctl'));

    const res = await sync();

    expect(deployedAddresses()).toEqual([MASTER_POLL_ADDRESS]);
    expect(res.json.mock.calls[0][0].skipped).toEqual([
      expect.objectContaining({
        location: 'dome',
        reason: 'firmware_below_minimum',
        firmwareVersion: '1.2.2',
      }),
    ]);
  });
});
