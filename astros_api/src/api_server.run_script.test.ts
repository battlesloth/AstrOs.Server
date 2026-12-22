import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { NoResultError, sql } from 'kysely';
import { ApiServer } from './api_server.js';
import { getDb } from './dal/database.js';
import { ScriptRepository } from './dal/repositories/script_repository.js';
import { logger } from 'src/logger.js';
import {
  MaestroChannel,
  ModuleChannelTypes,
  ScriptChannelState,
  ScriptChannelType,
} from './models/index.js';

function mockRes() {
  const res: { status: Mock; json: Mock } = { status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  return res;
}

type Handler = (req: unknown, res: unknown, next: unknown) => Promise<void>;

// Run and a remote trigger load a script with the strict getScript (T-034,
// T-037), so a script whose module was deleted can't play its old stored copy.
// Since T-038 the Scripts page disables Run for such a script, but AstrOs.Screen
// and the mobile remote reach runScript through remoteControl: for a deleted
// module the strict load is the server's only guard. (A disabled or
// type-changed channel still runs: .docs/BACKLOG.md, "Remote triggers run a
// script that needs repair".)
describe('ApiServer script run', () => {
  let server: ApiServer;
  let addToQueue: Mock;

  beforeEach(async () => {
    server = await ApiServer.bootstrap({
      configOverrides: {
        apiPort: 0,
        websocketPort: 0,
        jwtKey: 'run-script-test-key',
        skipSerialSetup: true,
      },
    });
    addToQueue = vi.fn();
    (server as unknown as { animationQueue: { addToQueue: Mock } }).animationQueue.addToQueue =
      addToQueue;

    const db = getDb();
    const body = await db
      .selectFrom('locations')
      .select('id')
      .where('name', '=', 'body')
      .executeTakeFirstOrThrow();
    await sql`INSERT INTO uart_modules (id, location_id, name, uart_type, uart_channel, baud_rate)
              VALUES ('run-maestro', ${body.id}, 'Body Maestro', 104, 1, 115200)`.execute(db);
    await sql`INSERT INTO maestro_boards (id, parent_id, board_id, name, channel_count)
              VALUES ('run-board', 'run-maestro', 0, 'Board 1', 24)`.execute(db);
    await sql`INSERT INTO maestro_channels
                (id, board_id, channel_number, name, enabled, is_servo, min_pos, max_pos, home_pos, inverted)
              VALUES ('run-servo', 'run-board', 1, 'Right Pan', 1, 1, 600, 2400, 1500, 0)`.execute(
      db,
    );

    const servo = new MaestroChannel(
      'run-servo',
      'run-board',
      'Right Pan',
      true,
      1,
      true,
      600,
      2400,
      1500,
      false,
      5000,
    );
    await new ScriptRepository(db).upsertScript({
      id: 's-run-maestro',
      scriptName: 'run test',
      description: '',
      lastSaved: new Date(),
      durationDS: 0,
      playlistCount: 0,
      deploymentStatus: {},
      needsRepair: false,
      scriptChannels: [
        {
          id: 'lane-servo',
          scriptId: 's-run-maestro',
          channelType: ScriptChannelType.SERVO,
          parentModuleId: 'run-maestro',
          moduleChannelId: 'run-servo',
          moduleChannelType: ModuleChannelTypes.MaestroChannel,
          moduleChannel: servo,
          maxDuration: 0,
          events: {},
          label: null,
          channelState: ScriptChannelState.Ok,
        },
      ],
    });
  });

  afterEach(async () => {
    await server?.shutdown();
    vi.restoreAllMocks();
  });

  async function run(handler: string) {
    const res = mockRes();
    const call = (server as unknown as Record<string, Handler>)[handler](
      { query: { id: 's-run-maestro' } },
      res,
      vi.fn(),
    );
    return { res, call };
  }

  // runScript is Run's route; remoteControl hands it an id not starting 'p'.
  it.each(['runScript', 'remoteControl'])(
    '%s refuses a script whose module was deleted, and queues nothing',
    async (handler) => {
      // The positive control: while the module is there, it queues the script.
      const before = await run(handler);
      await before.call;
      expect(before.res.status.mock.calls).toEqual([[200]]);
      expect(addToQueue).toHaveBeenCalledTimes(1);

      await sql`DELETE FROM uart_modules WHERE id = 'run-maestro'`.execute(getDb());
      // The specifier the channel readers log through (CLAUDE.md Vitest gotchas).
      const readerLog = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
      // getScriptAllowingMissing would load it, its lane missing: the
      // strict load is what refuses it.
      const loaded = await new ScriptRepository(getDb()).getScriptAllowingMissing('s-run-maestro');
      expect(loaded.scriptChannels[0]?.channelState).toBe(ScriptChannelState.Missing);

      const after = await run(handler);
      // The handler rejects; in production the route's withSerialGuard answers
      // 500 for it. The reader logs the missing row on the way.
      await expect(after.call).rejects.toBeInstanceOf(NoResultError);
      expect(readerLog).toHaveBeenCalledWith(
        'UartRepository.readMaestroChannel',
        expect.anything(),
      );
      expect(after.res.status).not.toHaveBeenCalled();
      expect(addToQueue).toHaveBeenCalledTimes(1);
    },
  );
});
