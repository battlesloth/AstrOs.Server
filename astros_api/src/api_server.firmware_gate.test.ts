import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock, MockInstance } from 'vitest';
import { ApiServer } from './api_server.js';
import { getDb } from './dal/database.js';
import { ControllerRepository } from './dal/repositories/controller_repository.js';
import { LocationsRepository } from './dal/repositories/locations_repository.js';
import { PlaylistRepository } from './dal/repositories/playlist_repository.js';
import { ScriptRepository } from './dal/repositories/script_repository.js';
import { MASTER_POLL_ADDRESS } from './firmware/post_deploy_heartbeat.js';
// The specifier api_server.ts imports the logger by (CLAUDE.md Vitest gotchas).
import { logger } from './logger.js';
import { ModuleSubType } from './models/index.js';
import { PlaylistType } from './models/playlists/playlistType.js';
import { TrackType } from './models/playlists/trackType.js';
import { ScriptConverter } from './scripting/script_converter.js';
import { SerialMessageType } from './serial/serial_message.js';
import {
  SerialWorkerResponseType,
  type PollNakResponse,
  type PollResponse,
} from './serial/serial_worker_response.js';
import type { WebSocket } from 'ws';

const CORE_MAC = 'AA:BB:CC:DD:EE:32';

// Omitting firmwareVersion is what handlePollAck produces for a POLL_ACK
// without one.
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

function pollNak(address: string, name: string): PollNakResponse {
  return { type: SerialWorkerResponseType.POLL_NAK, controller: { address, name } };
}

function mockRes() {
  const res: { status: Mock; json: Mock } = { status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  return res;
}

type Handler = (req: unknown, res: unknown, next: unknown) => Promise<void>;

// The run and command gate (T-040): a controller whose fresh firmware version
// is below FirmwareConfig.MINIMUM_FIRMWARE_VERSION (1.3.0) can't read the
// Maestro config it was synced while on 1.3.0. While it reports one, every
// run and upload is refused, and so is every command to that controller.
// Body has the master (the sentinel MAC); core gets a padawan here, as on
// the bench; dome has no controller.
describe('ApiServer firmware gate on runs and commands', () => {
  let server: ApiServer;
  let postMessage: Mock;
  let addToQueue: Mock;
  let logInfo: MockInstance;
  let coreLocationId: string;
  let bodyLocationId: string;

  beforeEach(async () => {
    server = await ApiServer.bootstrap({
      configOverrides: {
        apiPort: 0,
        websocketPort: 0,
        jwtKey: 'firmware-gate-test-key',
        skipSerialSetup: true,
      },
    });
    const db = getDb();
    const controllers = new ControllerRepository(db);
    await controllers.insertControllers([{ id: '', name: 'core-ctl', address: CORE_MAC }]);
    const coreController = await controllers.getControllerByAddress(CORE_MAC);
    if (coreController === null) throw new Error('seed failed: core controller not inserted');
    const locations = new LocationsRepository(db);
    const all = await locations.getLocations();
    const core = all.find((l) => l.locationName === 'core');
    const body = all.find((l) => l.locationName === 'body');
    if (core === undefined || body === undefined) throw new Error('seed failed: locations missing');
    coreLocationId = core.id;
    bodyLocationId = body.id;
    await db
      .transaction()
      .execute((trx) => locations.setLocationController(trx, core.id, coreController.id));

    await new ScriptRepository(db).upsertScript({
      id: 's-gate',
      scriptName: 'gate test',
      description: '',
      lastSaved: new Date(),
      durationDS: 0,
      playlistCount: 0,
      deploymentStatus: {},
      needsRepair: false,
      scriptChannels: [],
    });
    await new PlaylistRepository(db).upsertPlaylist({
      id: 'p-gate',
      playlistName: 'gate test',
      description: '',
      playlistType: PlaylistType.Sequential,
      tracks: [
        {
          id: 'p-gate-track',
          playlistId: 'p-gate',
          idx: 0,
          durationDS: 0,
          randomWait: false,
          durationMaxDS: 0,
          trackType: TrackType.Script,
          trackId: 's-gate',
          trackName: 's-gate',
        },
      ],
      settings: { repeat: false, repeatCount: 0, randomDelay: false, delayMin: 0, delayMax: 0 },
    });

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
    addToQueue = vi.fn();
    (server as unknown as { animationQueue: { addToQueue: Mock } }).animationQueue.addToQueue =
      addToQueue;
    logInfo = vi.spyOn(logger, 'info');
  });

  afterEach(async () => {
    await server?.shutdown();
    vi.restoreAllMocks();
  });

  const report = (address: string, name: string, version?: string) =>
    server.handlePollResponse(pollAck(address, name, version));

  async function call(handler: string, req: unknown) {
    const res = mockRes();
    await (server as unknown as Record<string, Handler>)[handler](req, res, vi.fn());
    return res;
  }

  const gateLogs = () =>
    logInfo.mock.calls.filter(([msg]) => String(msg).startsWith('firmware gate:'));

  const servoTest = (controllerAddress: string) =>
    (server as unknown as { servoMoveCommand: (data: unknown) => Promise<void> }).servoMoveCommand({
      controllerAddress,
      controllerName: 'core-ctl',
      moduleSubType: ModuleSubType.maestro,
      moduleIdx: 0,
      channelNumber: 1,
      value: 1500,
    });

  // `sends` is where the request goes when it isn't refused: posted to the
  // serial worker, or added to the animation queue. `what` is the request as
  // the gate's log line names it.
  const CASES: Array<{
    name: string;
    handler: string;
    req: () => unknown;
    sends: 'post' | 'queue';
    what: string;
    ok: unknown;
  }> = [
    {
      name: 'scripts/upload',
      handler: 'uploadScript',
      req: () => ({ query: { id: 's-gate' } }),
      sends: 'post',
      what: 'upload of script s-gate',
      ok: { message: 'success', skipped: [] },
    },
    {
      name: 'scripts/run',
      handler: 'runScript',
      req: () => ({ query: { id: 's-gate' } }),
      sends: 'queue',
      what: 'run of script s-gate',
      ok: { message: 'success' },
    },
    {
      name: 'playlists/run',
      handler: 'runPlaylist',
      req: () => ({ query: { id: 'p-gate' } }),
      sends: 'queue',
      what: 'run of playlist p-gate',
      ok: { message: 'success' },
    },
    {
      name: 'remotecontrol with a script',
      handler: 'remoteControl',
      req: () => ({ query: { id: 's-gate' } }),
      sends: 'queue',
      what: 'run of script s-gate',
      ok: { message: 'success' },
    },
    {
      name: 'remotecontrol with a playlist',
      handler: 'remoteControl',
      req: () => ({ query: { id: 'p-gate' } }),
      sends: 'queue',
      what: 'run of playlist p-gate',
      ok: { message: 'success' },
    },
    {
      name: "directcommand to core's location",
      handler: 'directCommand',
      req: () => ({ body: { locationId: coreLocationId } }),
      sends: 'post',
      what: 'direct command',
      ok: { message: 'success' },
    },
  ];

  function expectSent(sends: 'post' | 'queue') {
    if (sends === 'post') {
      expect(postMessage).toHaveBeenCalledTimes(1);
      expect(addToQueue).not.toHaveBeenCalled();
    } else {
      expect(addToQueue).toHaveBeenCalledTimes(1);
      expect(postMessage).not.toHaveBeenCalled();
    }
  }

  it.each(CASES)(
    '$name answers 409 and sends nothing while core reports 1.2.2',
    async ({ handler, req, what }) => {
      await report(MASTER_POLL_ADDRESS, 'master', '1.3.0');
      await report(CORE_MAC, 'core-ctl', '1.2.2');

      const res = await call(handler, req());

      expect(res.status.mock.calls).toEqual([[409]]);
      expect(res.json.mock.calls).toEqual([
        [
          {
            error: 'firmware_below_minimum',
            message: 'Controller firmware is below the minimum 1.3.0: core (core-ctl, 1.2.2)',
            refused: [
              {
                location: 'core',
                controllerName: 'core-ctl',
                minimum: '1.3.0',
                reason: 'firmware_below_minimum',
                firmwareVersion: '1.2.2',
              },
            ],
          },
        ],
      ]);
      expect(postMessage).not.toHaveBeenCalled();
      expect(addToQueue).not.toHaveBeenCalled();
      expect(gateLogs()).toEqual([
        [`firmware gate: refusing ${what} for core (core-ctl): firmware 1.2.2, minimum 1.3.0`],
      ]);
    },
  );

  it.each(CASES)(
    '$name goes through when every controller meets the minimum',
    async ({ handler, req, sends, ok }) => {
      await report(MASTER_POLL_ADDRESS, 'master', '1.3.0');
      await report(CORE_MAC, 'core-ctl', '1.3.0');

      const res = await call(handler, req());

      expect(res.status.mock.calls).toEqual([[200]]);
      expect(res.json.mock.calls).toEqual([[ok]]);
      expectSent(sends);
      expect(gateLogs()).toEqual([]);
    },
  );

  // A version older than the watchdog timeout is gone, as for config sync:
  // reported at t0, read at t0 + 10 001 ms.
  it.each(CASES)(
    "$name goes through when core's 1.2.2 is stale",
    async ({ handler, req, sends }) => {
      const t0 = 1_800_000_000_000;
      const now = vi.spyOn(Date, 'now').mockReturnValue(t0);
      await report(CORE_MAC, 'core-ctl', '1.2.2');
      now.mockReturnValue(t0 + 10_001);
      await report(MASTER_POLL_ADDRESS, 'master', '1.3.0');

      const res = await call(handler, req());

      expect(res.status.mock.calls).toEqual([[200]]);
      expectSent(sends);
    },
  );

  // A version that was never reported isn't refused: an offline board's
  // messages go nowhere.
  it.each(CASES)(
    '$name goes through when core never reported a version',
    async ({ handler, req, sends }) => {
      await report(MASTER_POLL_ADDRESS, 'master', '1.3.0');

      const res = await call(handler, req());

      expect(res.status.mock.calls).toEqual([[200]]);
      expectSent(sends);
    },
  );

  it('refuses an upload before converting the script', async () => {
    await report(CORE_MAC, 'core-ctl', '1.2.2');
    const convert = vi.spyOn(ScriptConverter.prototype, 'convertScript');

    const res = await call('uploadScript', { query: { id: 's-gate' } });

    expect(res.status.mock.calls).toEqual([[409]]);
    expect(convert).not.toHaveBeenCalled();
  });

  // A direct command reaches one controller, so only that one is checked.
  it("sends a direct command to body's location while core reports 1.2.2", async () => {
    await report(MASTER_POLL_ADDRESS, 'master', '1.3.0');
    await report(CORE_MAC, 'core-ctl', '1.2.2');

    const res = await call('directCommand', { body: { locationId: bodyLocationId } });

    expect(res.status.mock.calls).toEqual([[200]]);
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ type: SerialMessageType.RUN_COMMAND }),
    );
  });

  it('drops a servo test to core while it reports 1.2.2, and still sends one to body', async () => {
    await report(MASTER_POLL_ADDRESS, 'master', '1.3.0');
    await report(CORE_MAC, 'core-ctl', '1.2.2');
    const logDebug = vi.spyOn(logger, 'debug');

    await servoTest(CORE_MAC);

    expect(postMessage).not.toHaveBeenCalled();
    expect(logDebug).toHaveBeenCalledWith(
      'firmware gate: dropping servo test for core-ctl: firmware 1.2.2, minimum 1.3.0',
    );

    await servoTest(MASTER_POLL_ADDRESS);

    expect(postMessage).toHaveBeenCalledTimes(1);
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ type: SerialMessageType.SERVO_TEST }),
    );
  });

  it('sends a servo test to core when its 1.2.2 is stale, or it never reported', async () => {
    await servoTest(CORE_MAC);
    expect(postMessage).toHaveBeenCalledTimes(1);

    const t0 = 1_800_000_000_000;
    const now = vi.spyOn(Date, 'now').mockReturnValue(t0);
    await report(CORE_MAC, 'core-ctl', '1.2.2');
    now.mockReturnValue(t0 + 10_001);

    await servoTest(CORE_MAC);

    expect(postMessage).toHaveBeenCalledTimes(2);
  });

  // A stop must always reach the droid.
  it('panic stop still reaches every controller while core reports 1.2.2', async () => {
    await report(MASTER_POLL_ADDRESS, 'master', '1.3.0');
    await report(CORE_MAC, 'core-ctl', '1.2.2');

    const res = await call('panicStop', {});

    expect(res.status.mock.calls).toEqual([[200]]);
    expect(postMessage).toHaveBeenCalledTimes(1);
    const [msg] = postMessage.mock.calls[0];
    expect(msg.type).toBe(SerialMessageType.PANIC_STOP);
    expect(msg.data.configs.map((c: { address: string }) => c.address)).toEqual(
      expect.arrayContaining([MASTER_POLL_ADDRESS, CORE_MAC]),
    );
  });
  // Jeff, 2026-12-14 (T-040 pre-push review): a missed poll (POLL_NAK) or a
  // lost serial link doesn't mean the board is offline. It may answer the
  // next poll, so a version below the minimum is kept until a newer POLL_ACK
  // replaces it or it ages out.
  it('keeps refusing core after a POLL_NAK while its 1.2.2 is fresh', async () => {
    await report(CORE_MAC, 'core-ctl', '1.2.2');
    await server.handlePollNak(pollNak(CORE_MAC, 'core-ctl'));

    const res = await call('runScript', { query: { id: 's-gate' } });

    expect(res.status.mock.calls).toEqual([[409]]);
    await servoTest(CORE_MAC);
    expect(postMessage).not.toHaveBeenCalled();
    expect(addToQueue).not.toHaveBeenCalled();
  });

  it('keeps refusing core after the serial link is lost', async () => {
    await report(CORE_MAC, 'core-ctl', '1.2.2');
    (server as unknown as { handleSerialLinkLost: () => void }).handleSerialLinkLost();

    const res = await call('runScript', { query: { id: 's-gate' } });

    expect(res.status.mock.calls).toEqual([[409]]);
  });

  // The kept version ages from its last POLL_ACK, not from the NAKs: an
  // unplugged board is NAKed every poll cycle (about 4 s), and a NAK that
  // refreshed it would block every run for as long as the board is gone.
  it("lets core's kept 1.2.2 age out 10 s after its last POLL_ACK, despite later NAKs", async () => {
    const t0 = 1_800_000_000_000;
    const now = vi.spyOn(Date, 'now').mockReturnValue(t0);
    await report(CORE_MAC, 'core-ctl', '1.2.2');
    now.mockReturnValue(t0 + 6_000);
    await server.handlePollNak(pollNak(CORE_MAC, 'core-ctl'));
    now.mockReturnValue(t0 + 10_000);
    await server.handlePollNak(pollNak(CORE_MAC, 'core-ctl'));
    now.mockReturnValue(t0 + 10_001);

    const res = await call('runScript', { query: { id: 's-gate' } });

    expect(res.status.mock.calls).toEqual([[200]]);
  });

  // A POLL_ACK without a version is older firmware (or a pre-1.2.0 master
  // relaying it): it replaces the version, so the gate stops refusing.
  it('stops refusing core when a newer POLL_ACK reports no version', async () => {
    await report(CORE_MAC, 'core-ctl', '1.2.2');
    await report(CORE_MAC, 'core-ctl');

    const res = await call('runScript', { query: { id: 's-gate' } });

    expect(res.status.mock.calls).toEqual([[200]]);
  });

  // Exactly the watchdog timeout old is still fresh, as for config sync.
  it('still refuses core when its 1.2.2 is exactly 10 000 ms old', async () => {
    const t0 = 1_800_000_000_000;
    const now = vi.spyOn(Date, 'now').mockReturnValue(t0);
    await report(CORE_MAC, 'core-ctl', '1.2.2');
    now.mockReturnValue(t0 + 10_000);

    const res = await call('runScript', { query: { id: 's-gate' } });

    expect(res.status.mock.calls).toEqual([[409]]);
  });

  // One toast per refused controller in T-041: every low board is named.
  it('names every controller below the minimum, in location order', async () => {
    await report(MASTER_POLL_ADDRESS, 'master', '1.2.2');
    await report(CORE_MAC, 'core-ctl', '1.2.0');

    const res = await call('runScript', { query: { id: 's-gate' } });

    expect(res.status.mock.calls).toEqual([[409]]);
    const body = res.json.mock.calls[0][0];
    expect(body.refused.map((r: { location: string }) => r.location)).toEqual(['body', 'core']);
    expect(body.message).toBe(
      'Controller firmware is below the minimum 1.3.0: body (master, 1.2.2), core (core-ctl, 1.2.0)',
    );
    expect(gateLogs()).toEqual([
      [
        'firmware gate: refusing run of script s-gate for body (master): firmware 1.2.2, minimum 1.3.0',
      ],
      [
        'firmware gate: refusing run of script s-gate for core (core-ctl): firmware 1.2.0, minimum 1.3.0',
      ],
    ]);
  });

  it('answers 404 for a missing playlist before the gate', async () => {
    await report(CORE_MAC, 'core-ctl', '1.2.2');

    const res = await call('runPlaylist', { query: { id: 'p-nope' } });

    expect(res.status.mock.calls).toEqual([[404]]);
  });

  // playlists/run now answers two 409s; the Vue store tells them apart by
  // `error`. upsertPlaylist refuses a cycle, so the stored row is edited.
  it('still answers the playlist_cycle 409 when every controller meets the minimum', async () => {
    await getDb()
      .updateTable('playlist_tracks')
      .set({ track_type: TrackType.Playlist, track_id: 'p-gate' })
      .where('id', '=', 'p-gate-track')
      .execute();
    await report(CORE_MAC, 'core-ctl', '1.3.0');

    const res = await call('runPlaylist', { query: { id: 'p-gate' } });

    expect(res.status.mock.calls).toEqual([[409]]);
    expect(res.json.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        error: 'playlist_cycle',
        offendingTrack: expect.objectContaining({ id: 'p-gate-track' }),
      }),
    );
    expect(addToQueue).not.toHaveBeenCalled();
  });

  // Never gated: formatting a rolled-back board's SD card must still work.
  it('formats SD while core reports 1.2.2', async () => {
    await report(CORE_MAC, 'core-ctl', '1.2.2');

    const res = await call('formatSD', { body: { controllers: [CORE_MAC] } });

    expect(res.status.mock.calls).toEqual([[200]]);
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ type: SerialMessageType.FORMAT_SD }),
    );
  });

  // The WebSocket route: a dropped move gets no reply and no broadcast.
  it('drops a SERVO_TEST message to core over the WebSocket, without answering', async () => {
    await report(MASTER_POLL_ADDRESS, 'master', '1.3.0');
    await report(CORE_MAC, 'core-ctl', '1.2.2');
    const updateClients = vi.spyOn(
      server as unknown as { updateClients: (m: unknown) => void },
      'updateClients',
    );
    const conn = { send: vi.fn() };
    const frame = (controllerAddress: string) =>
      JSON.stringify({
        msgType: 'SERVO_TEST',
        data: {
          controllerAddress,
          controllerName: 'any',
          moduleSubType: ModuleSubType.maestro,
          moduleIdx: 0,
          channelNumber: 1,
          value: 1500,
        },
      });

    server.handleWebsocketMessage(frame(CORE_MAC), conn as unknown as WebSocket);

    expect(postMessage).not.toHaveBeenCalled();
    expect(conn.send).not.toHaveBeenCalled();
    expect(updateClients).not.toHaveBeenCalled();

    server.handleWebsocketMessage(frame(MASTER_POLL_ADDRESS), conn as unknown as WebSocket);

    expect(postMessage).toHaveBeenCalledTimes(1);
  });
});
