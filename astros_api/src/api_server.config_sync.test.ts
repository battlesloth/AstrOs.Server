import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { ApiServer } from './api_server.js';
import { getDb } from './dal/database.js';
import { ControllerRepository } from './dal/repositories/controller_repository.js';
import { LocationsRepository } from './dal/repositories/locations_repository.js';
import { SerialWorkerResponseType, type PollResponse } from './serial/serial_worker_response.js';
import { SerialMessageType } from './serial/serial_message.js';
import { MASTER_POLL_ADDRESS } from './firmware/post_deploy_heartbeat.js';

const DOME_MAC = 'AA:BB:CC:DD:EE:31';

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
    vi.restoreAllMocks();
    await server.shutdown();
  });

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
});
