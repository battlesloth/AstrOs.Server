import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Kysely } from 'kysely';
import { Database } from '../types.js';
import { createKyselyConnection, migrateToLatest } from '../database.js';
import { ScriptRepository } from './script_repository.js';
import {
  BaseChannel,
  GpioChannel,
  I2cChannel,
  KangarooX2Channel,
  MaestroChannel,
  ModuleChannelTypes,
  ModuleSubType,
  Script,
  ScriptChannel,
  ScriptChannelState,
  ScriptChannelType,
  UartChannel,
} from '../../models/index.js';
import { logger } from 'src/logger.js';
import * as uartRepository from './module_repositories/uart_repository.js';

// readMaestroChannel passes through unless a test sets an error for it to
// fail with. Mocked through the specifier script_repository.ts imports.
const maestroRead = vi.hoisted(() => ({ error: undefined as Error | undefined }));
vi.mock('./module_repositories/uart_repository.js', async (importOriginal) => {
  const original = await importOriginal<typeof uartRepository>();
  return {
    ...original,
    readMaestroChannel: (...args: Parameters<typeof original.readMaestroChannel>) =>
      maestroRead.error === undefined
        ? original.readMaestroChannel(...args)
        : Promise.reject(maestroRead.error),
  };
});

// T-038: a script needs repair when any of its channels has a state other
// than Ok (T-034's scriptChannelState), the rule that opens the scripter's
// repair wizard.
describe('ScriptRepository: needsRepair', () => {
  let db: Kysely<Database>;
  let raw: ReturnType<typeof createKyselyConnection>['raw'];
  let repo: ScriptRepository;

  beforeEach(async () => {
    maestroRead.error = undefined;
    // A missing channel logs by design (the reader at error, the load at
    // warn): keep them out of the test output.
    vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    const conn = createKyselyConnection();
    db = conn.db;
    raw = conn.raw;
    await migrateToLatest(db);
    repo = new ScriptRepository(db);
    seed();
    await repo.upsertScript(
      script('s-lanes', [
        scriptChannel(
          'sc-servo',
          ScriptChannelType.SERVO,
          ModuleChannelTypes.MaestroChannel,
          servo(),
        ),
        scriptChannel('sc-gpio', ScriptChannelType.GPIO, ModuleChannelTypes.GpioChannel, gpio()),
      ]),
    );
    await repo.upsertScript(
      script('s-other', [
        scriptChannel(
          'sc-digital',
          ScriptChannelType.GPIO,
          ModuleChannelTypes.MaestroChannel,
          digital(),
        ),
      ]),
    );
    await repo.upsertScript(script('s-empty', []));
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await db.destroy();
  });

  function locationId(name: string): string {
    return (raw.prepare('SELECT id FROM locations WHERE name = ?').get(name) as { id: string }).id;
  }

  // A dome Maestro with a servo channel (1) and a digital one (2), and a body
  // GPIO channel.
  function seed(): void {
    raw
      .prepare(
        `INSERT INTO uart_modules (id, location_id, name, uart_type, uart_channel, baud_rate)
         VALUES ('maestro-mod', ?, 'Dome Maestro', 4, 1, 115200)`,
      )
      .run(locationId('dome'));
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
         VALUES ('servo-ch', 'board-1', 1, 'Right Pan', 1, 1, 600, 2400, 1500, 0),
                ('digital-ch', 'board-1', 2, 'Periscope Light', 1, 0, 600, 2400, 1500, 0)`,
      )
      .run();
    raw
      .prepare(
        `INSERT INTO gpio_channels (id, location_id, channel_number, name, default_high, enabled)
         VALUES ('gpio-1', ?, 0, 'Holo Light', 0, 1)`,
      )
      .run(locationId('body'));
  }

  function servo(): MaestroChannel {
    return new MaestroChannel(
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
    );
  }

  function digital(): MaestroChannel {
    return new MaestroChannel(
      'digital-ch',
      'board-1',
      'Periscope Light',
      true,
      2,
      false,
      600,
      2400,
      1500,
      false,
      5000,
    );
  }

  function gpio(): GpioChannel {
    return new GpioChannel('gpio-1', locationId('body'), 0, true, 'Holo Light', false);
  }

  function scriptChannel(
    id: string,
    channelType: ScriptChannelType,
    moduleChannelType: string,
    moduleChannel: BaseChannel,
  ): ScriptChannel {
    return {
      id,
      scriptId: '',
      channelType,
      parentModuleId: moduleChannel.parentId,
      moduleChannelId: moduleChannel.id,
      moduleChannelType,
      moduleChannel,
      maxDuration: 0,
      events: {},
      label: null,
      channelState: ScriptChannelState.Ok,
    };
  }

  function script(id: string, channels: ScriptChannel[], needsRepair = false): Script {
    return {
      id,
      scriptName: id,
      description: '',
      lastSaved: new Date(),
      durationDS: 0,
      playlistCount: 0,
      deploymentStatus: {},
      scriptChannels: channels.map((ch) => ({ ...ch, scriptId: id })),
      needsRepair,
    };
  }

  async function listed(): Promise<Record<string, boolean>> {
    const scripts = await repo.getScripts();
    return Object.fromEntries(scripts.map((s) => [s.id, s.needsRepair]));
  }

  // Each breaks one of s-lanes' two channels, as the Modules page would.
  const BREAKS = [
    {
      state: ScriptChannelState.Disabled,
      how: 'a Maestro channel turned off',
      sql: "UPDATE maestro_channels SET enabled = 0 WHERE id = 'servo-ch'",
    },
    {
      state: ScriptChannelState.Disabled,
      how: 'a GPIO channel turned off',
      sql: "UPDATE gpio_channels SET enabled = 0 WHERE id = 'gpio-1'",
    },
    {
      state: ScriptChannelState.TypeChanged,
      how: 'a servo channel switched to digital',
      sql: "UPDATE maestro_channels SET is_servo = 0 WHERE id = 'servo-ch'",
    },
    {
      state: ScriptChannelState.Missing,
      how: 'a GPIO channel row gone',
      sql: "DELETE FROM gpio_channels WHERE id = 'gpio-1'",
    },
  ];

  describe('getScripts', () => {
    it('flags no script while every channel is ok', async () => {
      expect(await listed()).toEqual({ 's-lanes': false, 's-other': false, 's-empty': false });
    });

    it.each(BREAKS)('flags only the script with a $state channel ($how)', async ({ sql }) => {
      raw.prepare(sql).run();

      expect(await listed()).toEqual({ 's-lanes': true, 's-other': false, 's-empty': false });
    });

    // The commonest Missing: deleting a module deletes its channels.
    it('flags every script on a module once the module is deleted', async () => {
      raw.prepare("DELETE FROM uart_modules WHERE id = 'maestro-mod'").run();

      expect(await listed()).toEqual({ 's-lanes': true, 's-other': true, 's-empty': false });
    });

    it('clears the flag once the channel is fixed', async () => {
      raw.prepare("UPDATE maestro_channels SET enabled = 0 WHERE id = 'servo-ch'").run();
      expect((await listed())['s-lanes']).toBe(true);

      raw.prepare("UPDATE maestro_channels SET enabled = 1 WHERE id = 'servo-ch'").run();

      expect((await listed())['s-lanes']).toBe(false);
    });
  });

  describe('the single-script loads', () => {
    it.each(BREAKS)(
      'getScriptAllowingMissing flags a script with a $state channel ($how)',
      async ({ sql }) => {
        raw.prepare(sql).run();

        expect((await repo.getScriptAllowingMissing('s-lanes')).needsRepair).toBe(true);
        expect((await repo.getScriptAllowingMissing('s-other')).needsRepair).toBe(false);
      },
    );

    // getScript throws for a missing row (T-034), so only the states it loads.
    it.each(BREAKS.filter((b) => b.state !== ScriptChannelState.Missing))(
      'getScript flags a script with a $state channel ($how)',
      async ({ sql }) => {
        raw.prepare(sql).run();

        expect((await repo.getScript('s-lanes')).needsRepair).toBe(true);
        expect((await repo.getScript('s-other')).needsRepair).toBe(false);
      },
    );

    // Only a hand edit makes one; T-034 loads it as Missing under both loads.
    it('flags a script channel of a type the server does not load', async () => {
      raw
        .prepare(
          "UPDATE script_channels SET module_channel_type = 'FutureChannel' WHERE id = 'sc-gpio'",
        )
        .run();

      expect((await repo.getScript('s-lanes')).needsRepair).toBe(true);
      expect((await repo.getScriptAllowingMissing('s-lanes')).needsRepair).toBe(true);
      expect(await listed()).toEqual({ 's-lanes': true, 's-other': false, 's-empty': false });
    });

    it('flags neither load while every channel is ok', async () => {
      expect((await repo.getScript('s-lanes')).needsRepair).toBe(false);
      expect((await repo.getScriptAllowingMissing('s-lanes')).needsRepair).toBe(false);
    });
  });

  it("ignores a save request's needsRepair", async () => {
    await repo.upsertScript(
      script(
        's-lanes',
        [
          scriptChannel(
            'sc-servo',
            ScriptChannelType.SERVO,
            ModuleChannelTypes.MaestroChannel,
            servo(),
          ),
        ],
        true,
      ),
    );

    expect((await listed())['s-lanes']).toBe(false);
    expect((await repo.getScript('s-lanes')).needsRepair).toBe(false);
  });

  // Copy loads with the strict getScript, so a disabled or type-changed lane
  // is copied with the script, and the copy needs repair too.
  it('a copy of a script that needs repair needs repair too', async () => {
    raw.prepare("UPDATE maestro_channels SET is_servo = 0 WHERE id = 'servo-ch'").run();

    const copy = await repo.copyScript('s-lanes');

    expect(copy.needsRepair).toBe(true);
    expect((await listed())[copy.id]).toBe(true);
  });

  it('a copy of a script that needs no repair needs none', async () => {
    const copy = await repo.copyScript('s-lanes');

    expect(copy.needsRepair).toBe(false);
  });

  // The tests above delete a Maestro module or a GPIO row. A serial, Kangaroo or
  // I2C module's lane points at nothing once the module is deleted too: a
  // Kangaroo's channel is its kangaroo_x2 row, and a generic serial or I2C
  // module is its own channel.
  describe('a deleted serial, Kangaroo or I2C module', () => {
    const MODULES = [
      {
        kind: 'generic serial',
        table: 'uart_modules',
        moduleId: 'serial-mod',
        channelId: 'serial-mod',
        name: 'Sound Board',
        location: 'body',
      },
      {
        kind: 'Kangaroo',
        table: 'uart_modules',
        moduleId: 'kang-mod',
        channelId: 'kang-sub',
        name: 'Legs',
        location: 'body',
      },
      {
        kind: 'generic I2C',
        table: 'i2c_modules',
        moduleId: 'i2c-mod',
        channelId: 'i2c-mod',
        name: 'Dome Lights',
        location: 'dome',
      },
    ];

    beforeEach(async () => {
      raw
        .prepare(
          `INSERT INTO uart_modules (id, location_id, name, uart_type, uart_channel, baud_rate)
           VALUES ('serial-mod', ?, 'Sound Board', 101, 2, 9600),
                  ('kang-mod', ?, 'Legs', 102, 3, 9600)`,
        )
        .run(locationId('body'), locationId('body'));
      raw
        .prepare(
          `INSERT INTO kangaroo_x2 (id, parent_id, ch1_name, ch2_name)
           VALUES ('kang-sub', 'kang-mod', 'Drive', 'Turn')`,
        )
        .run();
      raw
        .prepare(
          `INSERT INTO i2c_modules (id, location_id, name, i2c_address, i2c_type)
           VALUES ('i2c-mod', ?, 'Dome Lights', 64, 201)`,
        )
        .run(locationId('dome'));
      await repo.upsertScript(
        script('s-modules', [
          scriptChannel(
            'sc-serial',
            ScriptChannelType.GENERIC_UART,
            ModuleChannelTypes.UartChannel,
            new UartChannel(
              'serial-mod',
              'serial-mod',
              'Sound Board',
              ModuleSubType.genericSerial,
              true,
            ),
          ),
          scriptChannel(
            'sc-kang',
            ScriptChannelType.KANGAROO,
            ModuleChannelTypes.KangarooX2Channel,
            new KangarooX2Channel('kang-sub', 'kang-mod', 'Legs', 'Drive', 'Turn'),
          ),
          scriptChannel(
            'sc-i2c',
            ScriptChannelType.GENERIC_I2C,
            ModuleChannelTypes.I2cChannel,
            new I2cChannel('i2c-mod', 'i2c-mod', 'Dome Lights', true),
          ),
        ]),
      );
    });

    it.each(MODULES)(
      'flags the script once its $kind module is deleted, and loads that lane alone as missing, by its saved name',
      async ({ table, moduleId, channelId, name, location }) => {
        expect((await listed())['s-modules']).toBe(false);

        raw.prepare(`DELETE FROM ${table} WHERE id = ?`).run(moduleId);

        expect(await listed()).toEqual({
          's-lanes': false,
          's-other': false,
          's-empty': false,
          's-modules': true,
        });
        const loaded = await repo.getScriptAllowingMissing('s-modules');
        expect(loaded.needsRepair).toBe(true);
        const states = Object.fromEntries(
          loaded.scriptChannels.map((ch) => [ch.moduleChannelId, ch.channelState]),
        );
        expect(states).toEqual({
          'serial-mod': ScriptChannelState.Ok,
          'kang-sub': ScriptChannelState.Ok,
          'i2c-mod': ScriptChannelState.Ok,
          [channelId]: ScriptChannelState.Missing,
        });
        const gone = loaded.scriptChannels.find((ch) => ch.moduleChannelId === channelId);
        // a module that is its own channel saves its name as both
        expect(gone?.label).toEqual({
          channelName: name,
          locationName: location,
          moduleName: name,
        });
      },
    );
  });

  describe('getScriptIdsNeedingRepair', () => {
    beforeEach(() => {
      raw.prepare("UPDATE maestro_channels SET enabled = 0 WHERE id = 'servo-ch'").run();
      raw.prepare("UPDATE maestro_channels SET is_servo = 1 WHERE id = 'digital-ch'").run();
    });

    it('with no ids, names every script that needs repair', async () => {
      expect(await repo.getScriptIdsNeedingRepair()).toEqual(new Set(['s-lanes', 's-other']));
    });

    it('with ids, names only those of them that need repair', async () => {
      expect(await repo.getScriptIdsNeedingRepair(['s-other', 's-empty'])).toEqual(
        new Set(['s-other']),
      );
    });

    // A playlist with no Script track asks about no script.
    it('with an empty list, names none', async () => {
      expect(await repo.getScriptIdsNeedingRepair([])).toEqual(new Set());
    });

    it('never names a deleted script, even by id', async () => {
      await repo.deleteScript('s-other');

      expect(await repo.getScriptIdsNeedingRepair()).toEqual(new Set(['s-lanes']));
      expect(await repo.getScriptIdsNeedingRepair(['s-other'])).toEqual(new Set());
    });

    // The cost its JSDoc promises: a script's channels are read only until
    // one is broken, and an empty list runs no query at all.
    it("stops reading a script's channels at its first broken one", async () => {
      raw.prepare("UPDATE gpio_channels SET enabled = 0 WHERE id = 'gpio-1'").run();
      const reads = vi.spyOn(
        ScriptRepository.prototype as unknown as {
          readModuleChannelIfPresent: () => Promise<BaseChannel | undefined>;
        },
        'readModuleChannelIfPresent',
      );

      expect(await repo.getScriptIdsNeedingRepair(['s-lanes'])).toEqual(new Set(['s-lanes']));
      expect(reads).toHaveBeenCalledTimes(1);
    });

    it('runs no query for an empty list', async () => {
      const select = vi.spyOn(db, 'selectFrom');

      await repo.getScriptIdsNeedingRepair([]);
      expect(select).not.toHaveBeenCalled();

      await repo.getScriptIdsNeedingRepair(['s-other']);
      expect(select).toHaveBeenCalled();
    });

    // Anything but a missing row still fails the load (the Contract's rule
    // has no state for an unreadable channel), and the log names the
    // channel that failed.
    describe('a channel read that fails', () => {
      const failure = new Error('SQLITE_IOERR: disk I/O error');

      beforeEach(() => {
        maestroRead.error = failure;
      });

      it('rejects, logging the script and the channel', async () => {
        await expect(repo.getScriptIdsNeedingRepair(['s-other'])).rejects.toBe(failure);

        expect(vi.mocked(logger.error)).toHaveBeenCalledWith(
          {
            err: failure,
            scriptId: 's-other',
            moduleChannelType: ModuleChannelTypes.MaestroChannel,
            moduleChannelId: 'digital-ch',
          },
          'ScriptRepository.getScriptIdsNeedingRepair: channel read failed',
        );
      });

      it('fails the Scripts list rather than flagging nothing', async () => {
        await expect(repo.getScripts()).rejects.toBe(failure);
      });
    });
  });
});
