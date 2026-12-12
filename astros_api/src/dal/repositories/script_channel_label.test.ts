import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Kysely } from 'kysely';
import { Database } from '../types.js';
import { createKyselyConnection, migrateToLatest } from '../database.js';
import { readScriptChannelLabel } from './script_channel_label.js';
import { ModuleChannelTypes } from '../../models/index.js';
import { logger } from 'src/logger.js';

describe('readScriptChannelLabel', () => {
  let db: Kysely<Database>;
  let raw: ReturnType<typeof createKyselyConnection>['raw'];

  beforeEach(async () => {
    const conn = createKyselyConnection();
    db = conn.db;
    raw = conn.raw;
    await migrateToLatest(db);
    seed();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await db.destroy();
  });

  function locationId(name: string): string {
    return (raw.prepare('SELECT id FROM locations WHERE name = ?').get(name) as { id: string }).id;
  }

  // One channel of each module channel type, each at one of the seeded
  // locations, plus a GPIO channel at a location whose name isn't body, core or dome.
  function seed(): void {
    raw
      .prepare(
        `INSERT INTO gpio_channels (id, location_id, channel_number, name, default_high, enabled)
         VALUES ('gpio-1', ?, 0, 'Holo Light', 0, 1)`,
      )
      .run(locationId('body'));
    raw
      .prepare(
        `INSERT INTO uart_modules (id, location_id, name, uart_type, uart_channel, baud_rate)
         VALUES ('maestro-mod', ?, 'Dome Maestro', 4, 1, 115200),
                ('kangaroo-mod', ?, 'Body Kangaroo', 2, 1, 9600),
                ('serial-mod', ?, 'Core Serial', 1, 2, 9600)`,
      )
      .run(locationId('dome'), locationId('body'), locationId('core'));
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
         VALUES ('maestro-ch', 'board-1', 1, 'Right Pan', 1, 1, 600, 2400, 1500, 0)`,
      )
      .run();
    raw
      .prepare(
        `INSERT INTO kangaroo_x2 (id, parent_id, ch1_name, ch2_name)
         VALUES ('kangaroo-ch', 'kangaroo-mod', 'Drive', 'Turn')`,
      )
      .run();
    raw
      .prepare(
        `INSERT INTO i2c_modules (id, location_id, name, i2c_address, i2c_type)
         VALUES ('i2c-mod', ?, 'Dome I2C', 64, 1)`,
      )
      .run(locationId('dome'));
    raw
      .prepare(
        `INSERT INTO locations (id, name, description, config_fingerprint)
         VALUES ('loc-other', 'Test Location', '', '')`,
      )
      .run();
    raw
      .prepare(
        `INSERT INTO gpio_channels (id, location_id, channel_number, name, default_high, enabled)
         VALUES ('gpio-other', 'loc-other', 0, 'Test Light', 0, 1)`,
      )
      .run();
  }

  it('labels a GPIO channel with its name and location, and no module', async () => {
    expect(await readScriptChannelLabel(db, ModuleChannelTypes.GpioChannel, 'gpio-1')).toEqual({
      channelName: 'Holo Light',
      locationName: 'body',
      moduleName: null,
    });
  });

  it("labels a Maestro channel with its own name, and its module's name and location", async () => {
    expect(
      await readScriptChannelLabel(db, ModuleChannelTypes.MaestroChannel, 'maestro-ch'),
    ).toEqual({ channelName: 'Right Pan', locationName: 'dome', moduleName: 'Dome Maestro' });
  });

  it("labels a Kangaroo channel with its module's name and location", async () => {
    expect(
      await readScriptChannelLabel(db, ModuleChannelTypes.KangarooX2Channel, 'kangaroo-ch'),
    ).toEqual({ channelName: 'Body Kangaroo', locationName: 'body', moduleName: 'Body Kangaroo' });
  });

  it("labels a UART channel (the module itself) with the module's name and location", async () => {
    expect(await readScriptChannelLabel(db, ModuleChannelTypes.UartChannel, 'serial-mod')).toEqual({
      channelName: 'Core Serial',
      locationName: 'core',
      moduleName: 'Core Serial',
    });
  });

  it("labels an I2C channel (the module itself) with the module's name and location", async () => {
    expect(await readScriptChannelLabel(db, ModuleChannelTypes.I2cChannel, 'i2c-mod')).toEqual({
      channelName: 'Dome I2C',
      locationName: 'dome',
      moduleName: 'Dome I2C',
    });
  });

  it("gives a null locationName when the location's name is not body, core or dome", async () => {
    expect(await readScriptChannelLabel(db, ModuleChannelTypes.GpioChannel, 'gpio-other')).toEqual({
      channelName: 'Test Light',
      locationName: null,
      moduleName: null,
    });
  });

  it('returns undefined when the channel row is gone', async () => {
    raw.prepare("DELETE FROM uart_modules WHERE id = 'maestro-mod'").run();
    raw.prepare("DELETE FROM uart_modules WHERE id = 'serial-mod'").run();

    expect(
      await readScriptChannelLabel(db, ModuleChannelTypes.MaestroChannel, 'maestro-ch'),
    ).toBeUndefined();
    expect(
      await readScriptChannelLabel(db, ModuleChannelTypes.UartChannel, 'serial-mod'),
    ).toBeUndefined();
    expect(
      await readScriptChannelLabel(db, ModuleChannelTypes.GpioChannel, 'no-such-gpio'),
    ).toBeUndefined();
  });

  it('returns undefined for a channel whose module row is gone (an orphan)', async () => {
    raw.pragma('foreign_keys = OFF');
    raw.prepare("DELETE FROM uart_modules WHERE id IN ('maestro-mod', 'kangaroo-mod')").run();
    raw.pragma('foreign_keys = ON');

    expect(
      await readScriptChannelLabel(db, ModuleChannelTypes.MaestroChannel, 'maestro-ch'),
    ).toBeUndefined();
    expect(
      await readScriptChannelLabel(db, ModuleChannelTypes.KangarooX2Channel, 'kangaroo-ch'),
    ).toBeUndefined();
  });

  it('returns undefined for a channel of each type whose location row is gone', async () => {
    raw.pragma('foreign_keys = OFF');
    raw.prepare("DELETE FROM locations WHERE id = 'loc-other'").run();
    raw.prepare("UPDATE uart_modules SET location_id = 'gone'").run();
    raw.prepare("UPDATE i2c_modules SET location_id = 'gone'").run();
    raw.pragma('foreign_keys = ON');

    const channels: ReadonlyArray<[string, string]> = [
      [ModuleChannelTypes.GpioChannel, 'gpio-other'],
      [ModuleChannelTypes.MaestroChannel, 'maestro-ch'],
      [ModuleChannelTypes.KangarooX2Channel, 'kangaroo-ch'],
      [ModuleChannelTypes.UartChannel, 'serial-mod'],
      [ModuleChannelTypes.I2cChannel, 'i2c-mod'],
    ];
    for (const [type, id] of channels) {
      expect(await readScriptChannelLabel(db, type, id), type).toBeUndefined();
    }
  });

  it('logs a failed read with the error and the channel, and rethrows', async () => {
    raw.exec('ALTER TABLE maestro_channels RENAME TO maestro_channels_gone');
    const error = vi.spyOn(logger, 'error');

    await expect(
      readScriptChannelLabel(db, ModuleChannelTypes.MaestroChannel, 'maestro-ch'),
    ).rejects.toThrow('no such table');

    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({
        err: expect.objectContaining({ message: expect.stringContaining('no such table') }),
        moduleChannelType: ModuleChannelTypes.MaestroChannel,
        moduleChannelId: 'maestro-ch',
      }),
      expect.stringContaining('readScriptChannelLabel'),
    );
  });

  it('returns undefined for an unknown module channel type', async () => {
    expect(await readScriptChannelLabel(db, 'NoSuchChannel', 'gpio-1')).toBeUndefined();
  });
});
