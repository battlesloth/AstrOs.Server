import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Kysely, NoResultError } from 'kysely';
import { Router } from 'express';
import { Database } from '../dal/types.js';
import { createKyselyConnection, migrateToLatest } from '../dal/database.js';
import { copyScript, registerScriptRoutes } from './scripts_controller.js';
import { ScriptRepository } from 'src/dal/repositories/script_repository.js';
import { logger } from 'src/logger.js';
import {
  MaestroChannel,
  ModuleChannelTypes,
  ModuleSubType,
  ModuleType,
  ScriptChannelState,
  ScriptChannelType,
} from '../models/index.js';

function mockRes() {
  const res: any = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  return res;
}

// T-034: the scripter's load (GET /scripts/?id=) returns a script one of
// whose channels' module was deleted, with that channel marked missing, so the
// repair wizard can open it. Copy keeps the strict load.
describe('Scripts Controller: a script whose channel is missing', () => {
  let db: Kysely<Database>;
  let raw: ReturnType<typeof createKyselyConnection>['raw'];

  beforeEach(async () => {
    const conn = createKyselyConnection();
    db = conn.db;
    raw = conn.raw;
    await migrateToLatest(db);
    await seedScriptOnDeletedModule();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await db.destroy();
  });

  // Script 's-1' with one servo lane on a dome Maestro channel holding a
  // point event; the Maestro module is then deleted.
  async function seedScriptOnDeletedModule(): Promise<void> {
    const dome = (
      raw.prepare("SELECT id FROM locations WHERE name = 'dome'").get() as { id: string }
    ).id;
    raw
      .prepare(
        `INSERT INTO uart_modules (id, location_id, name, uart_type, uart_channel, baud_rate)
         VALUES ('maestro-mod', ?, 'Dome Maestro', 4, 1, 115200)`,
      )
      .run(dome);
    raw
      .prepare(
        `INSERT INTO maestro_boards (id, parent_id, board_id, name, channel_count)
         VALUES ('board-1', 'maestro-mod', 0, 'Board 1', 24)`,
      )
      .run();
    raw
      .prepare(
        `INSERT INTO maestro_channels
           (id, board_id, channel_number, name, enabled, is_servo, min_pos, max_pos, home_pos, inverted)
         VALUES ('servo-ch', 'board-1', 1, 'Right Pan', 1, 1, 600, 2400, 1500, 0)`,
      )
      .run();
    await new ScriptRepository(db).upsertScript({
      id: 's-1',
      scriptName: 'Wave',
      description: '',
      lastSaved: new Date(),
      durationDS: 0,
      playlistCount: 0,
      deploymentStatus: {},
      needsRepair: false,
      scriptChannels: [
        {
          id: 'sc-servo',
          scriptId: 's-1',
          channelType: ScriptChannelType.SERVO,
          parentModuleId: 'maestro-mod',
          moduleChannelId: 'servo-ch',
          moduleChannelType: ModuleChannelTypes.MaestroChannel,
          moduleChannel: new MaestroChannel(
            'servo-ch',
            'board-1',
            'Right Pan',
            true,
            1,
            true,
            600,
            2400,
            1500,
            false,
            5000,
          ),
          maxDuration: 0,
          events: {
            'e-1': {
              id: 'e-1',
              scriptChannel: 'sc-servo',
              moduleType: ModuleType.uart,
              moduleSubType: ModuleSubType.maestro,
              time: 1.5,
              endTime: null,
              event: { channel: 1, isServo: true, position: 1800, speed: 20, acceleration: 0 },
            },
          },
          label: null,
          channelState: ScriptChannelState.Ok,
        },
      ],
    });
    raw.prepare("DELETE FROM uart_modules WHERE id = 'maestro-mod'").run();
  }

  const passthroughAuth = (_req: unknown, _res: unknown, next: () => void) => next();

  function getRouteHandler() {
    const router = Router();
    registerScriptRoutes(router, passthroughAuth, db);
    const [layer] = router.stack.filter(
      (l) => l.route?.path === '/scripts/' && (l.route as any).methods.get,
    );
    return layer?.route?.stack[1].handle as (
      req: unknown,
      res: unknown,
      next: unknown,
    ) => Promise<void>;
  }

  it('GET /scripts/?id= answers 200 with the missing channel', async () => {
    const res = mockRes();

    await getRouteHandler()({ query: { id: 's-1' } }, res, vi.fn());

    expect(res.status.mock.calls).toEqual([[200]]);
    const [channel] = res.json.mock.calls[0][0].scriptChannels;
    expect(channel).toMatchObject({
      id: 'sc-servo',
      channelState: ScriptChannelState.Missing,
      label: { channelName: 'Right Pan', locationName: 'dome', moduleName: 'Dome Maestro' },
    });
    expect(Object.keys(channel.events)).toEqual(['e-1']);
  });

  it('GET /scripts/?id= still answers 500 for a script id with no script', async () => {
    const errorSpy = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    const res = mockRes();

    await getRouteHandler()({ query: { id: 'no-such-script' } }, res, vi.fn());

    expect(res.status.mock.calls).toEqual([[500]]);
    expect(res.json.mock.calls).toEqual([[{ message: 'Internal server error' }]]);
    expect(errorSpy).toHaveBeenCalledWith(expect.any(NoResultError));
  });

  it("copy still refuses it (500), on the strict load's NoResultError", async () => {
    const errorSpy = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    const res = mockRes();

    await copyScript(db, { body: { id: 's-1' } }, res, vi.fn());

    expect(res.status.mock.calls).toEqual([[500]]);
    expect(errorSpy).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.any(NoResultError), scriptId: 's-1' }),
      'copyScript: copy failed',
    );
  });
});
