import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Kysely, Migration, MigrationProvider, Migrator } from 'kysely';
import { Database } from '../types.js';
import { createKyselyConnection, migrateToLatest } from '../database.js';
import {
  migration_0,
  migration_1,
  migration_2,
  migration_3,
  migration_4,
  migration_5,
  migration_6,
  migration_7,
  migration_8,
  migration_9,
  migration_m010,
  migration_m011,
  migration_m012,
} from './index.js';
import { readScriptChannelLabel } from '../repositories/script_channel_label.js';
import { ModuleChannelTypes } from '../../models/index.js';
import { logger } from 'src/logger.js';

const m011Migrations: Record<string, Migration> = {
  '0_initial': migration_0,
  '1_add_script_evt_id': migration_1,
  '2_add_script_duration': migration_2,
  '3_add_playlists': migration_3,
  '4_add_random_wait': migration_4,
  '5_fix_controller_locations_type': migration_5,
  '6_add_foreign_keys': migration_6,
  '7_rename_remote_config_key': migration_7,
  '8_fix_script_duration_units': migration_8,
  '9_add_script_event_end_time': migration_9,
  m010_add_maestro_release_ms: migration_m010,
  m011_random_span_speed_range: migration_m011,
};

const m011Provider: MigrationProvider = new (class implements MigrationProvider {
  async getMigrations(): Promise<Record<string, Migration>> {
    return m011Migrations;
  }
})();

const m012Provider: MigrationProvider = new (class implements MigrationProvider {
  async getMigrations(): Promise<Record<string, Migration>> {
    return { ...m011Migrations, m012_script_channel_labels: migration_m012 };
  }
})();

const LABEL_COLUMNS = ['label_channel_name', 'label_location_name', 'label_module_name'];

interface ColumnInfo {
  name: string;
  type: string;
  notnull: number;
}

interface LabelColumns {
  id: string;
  label_channel_name: string | null;
  label_location_name: string | null;
  label_module_name: string | null;
}

describe('m012_script_channel_labels: a saved label on each script channel', () => {
  let db: Kysely<Database>;
  let raw: ReturnType<typeof createKyselyConnection>['raw'];

  beforeEach(() => {
    const conn = createKyselyConnection();
    db = conn.db;
    raw = conn.raw;
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await db.destroy();
  });

  async function migrateWith(provider: MigrationProvider): Promise<void> {
    const m = new Migrator({ db, provider });
    raw.pragma('foreign_keys = OFF');
    try {
      const result = await m.migrateToLatest();
      expect(result.error).toBeUndefined();
    } finally {
      raw.pragma('foreign_keys = ON');
    }
  }

  function labelColumnsInfo(): ColumnInfo[] {
    const columns = raw.pragma("table_info('script_channels')") as ColumnInfo[];
    return columns.filter((c) => LABEL_COLUMNS.includes(c.name));
  }

  function locationId(name: string): string {
    return (raw.prepare('SELECT id FROM locations WHERE name = ?').get(name) as { id: string }).id;
  }

  // One channel of each module channel type, each at its own seeded location,
  // and a GPIO channel at a location whose name isn't body, core or dome.
  function seedModules(): void {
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

  // Raw SQL naming only the m011-era columns.
  function insertScriptChannel(
    id: string,
    scriptId: string,
    moduleChannelType: string,
    moduleChannelId: string,
  ): void {
    raw
      .prepare(
        `INSERT OR IGNORE INTO scripts (id, name, description, last_modified, enabled, duration_ds)
         VALUES (?, ?, '', 0, 1, 0)`,
      )
      .run(scriptId, scriptId);
    raw
      .prepare(
        `INSERT INTO script_channels
           (id, script_id, channel_type, parent_module_id, module_channel_id, module_channel_type)
         VALUES (?, ?, 1, 'pm', ?, ?)`,
      )
      .run(id, scriptId, moduleChannelId, moduleChannelType);
  }

  const LIVE_CHANNELS: ReadonlyArray<[string, string, string]> = [
    ['sc-gpio', ModuleChannelTypes.GpioChannel, 'gpio-1'],
    ['sc-maestro', ModuleChannelTypes.MaestroChannel, 'maestro-ch'],
    ['sc-kangaroo', ModuleChannelTypes.KangarooX2Channel, 'kangaroo-ch'],
    ['sc-serial', ModuleChannelTypes.UartChannel, 'serial-mod'],
    ['sc-i2c', ModuleChannelTypes.I2cChannel, 'i2c-mod'],
    ['sc-other', ModuleChannelTypes.GpioChannel, 'gpio-other'],
  ];

  function seedLiveScriptChannels(): void {
    for (const [id, type, channelId] of LIVE_CHANNELS) {
      insertScriptChannel(id, 's-1', type, channelId);
    }
  }

  function labelsOf(id: string): LabelColumns {
    return raw
      .prepare(
        'SELECT id, label_channel_name, label_location_name, label_module_name FROM script_channels WHERE id = ?',
      )
      .get(id) as LabelColumns;
  }

  function allLabels(): LabelColumns[] {
    return raw
      .prepare(
        'SELECT id, label_channel_name, label_location_name, label_module_name FROM script_channels ORDER BY id',
      )
      .all() as LabelColumns[];
  }

  const NO_LABEL = { label_channel_name: null, label_location_name: null, label_module_name: null };

  it('runs right after m011_random_span_speed_range on a fresh database', async () => {
    await migrateToLatest(db);

    expect(labelColumnsInfo().map((c) => c.name)).toEqual(LABEL_COLUMNS);
    // kysely_migration's rowid order is the order Kysely ran them in.
    const ran = (
      raw.prepare('SELECT name FROM kysely_migration ORDER BY rowid').all() as { name: string }[]
    ).map((r) => r.name);
    expect(ran.indexOf('m012_script_channel_labels')).toBe(
      ran.indexOf('m011_random_span_speed_range') + 1,
    );
  });

  it('adds three nullable TEXT columns', async () => {
    await migrateWith(m012Provider);

    expect(labelColumnsInfo()).toEqual(
      LABEL_COLUMNS.map((name) => expect.objectContaining({ name, type: 'TEXT', notnull: 0 })),
    );
  });

  it('backfills each module channel type with the label readScriptChannelLabel reads', async () => {
    await migrateWith(m011Provider);
    seedModules();
    seedLiveScriptChannels();
    const warn = vi.spyOn(logger, 'warn');

    await migrateWith(m012Provider);

    for (const [id, type, channelId] of LIVE_CHANNELS) {
      const live = await readScriptChannelLabel(db, type, channelId);
      expect(live, id).toBeDefined();
      expect(labelsOf(id), id).toEqual({
        id,
        label_channel_name: live?.channelName,
        label_location_name: live?.locationName,
        label_module_name: live?.moduleName,
      });
    }
    // Spot-check the comparison isn't vacuous.
    expect(labelsOf('sc-maestro')).toEqual({
      id: 'sc-maestro',
      label_channel_name: 'Right Pan',
      label_location_name: 'dome',
      label_module_name: 'Dome Maestro',
    });
    expect(labelsOf('sc-other').label_location_name).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  it("leaves a script channel whose channel is gone without a label, and doesn't warn", async () => {
    await migrateWith(m011Provider);
    seedModules();
    insertScriptChannel('sc-gone-maestro', 's-1', ModuleChannelTypes.MaestroChannel, 'deleted');
    insertScriptChannel('sc-gone-serial', 's-1', ModuleChannelTypes.UartChannel, 'deleted');
    const warn = vi.spyOn(logger, 'warn');

    await migrateWith(m012Provider);

    expect(labelsOf('sc-gone-maestro')).toEqual({ id: 'sc-gone-maestro', ...NO_LABEL });
    expect(labelsOf('sc-gone-serial')).toEqual({ id: 'sc-gone-serial', ...NO_LABEL });
    expect(warn).not.toHaveBeenCalled();
  });

  it('leaves an orphaned channel and an unknown type without a label, named in one warning', async () => {
    await migrateWith(m011Provider);
    seedModules();
    seedLiveScriptChannels();
    insertScriptChannel('sc-unknown', 's-2', 'NoSuchChannel', 'gpio-1');
    // Orphan the Maestro channel (its module) and the other GPIO channel (its
    // location): only a hand edit with foreign keys off can do this.
    raw.pragma('foreign_keys = OFF');
    raw.prepare("DELETE FROM uart_modules WHERE id = 'maestro-mod'").run();
    raw.prepare("DELETE FROM locations WHERE id = 'loc-other'").run();
    raw.pragma('foreign_keys = ON');
    const warn = vi.spyOn(logger, 'warn');

    await migrateWith(m012Provider);

    for (const id of ['sc-maestro', 'sc-other', 'sc-unknown']) {
      expect(labelsOf(id), id).toEqual({ id, ...NO_LABEL });
    }
    expect(labelsOf('sc-gpio').label_channel_name).toBe('Holo Light');
    expect(warn).toHaveBeenCalledTimes(1);
    const message = String(warn.mock.calls[0]?.[0]);
    expect(message).toContain('m012_script_channel_labels');
    expect(message).toContain('sc-maestro (script s-1');
    expect(message).toContain('sc-other (script s-1');
    expect(message).toContain('sc-unknown (script s-2');
    expect(message).not.toContain('sc-gpio');
  });

  it('keeps a label already stored and fills only rows without one when up runs again', async () => {
    await migrateWith(m011Provider);
    seedModules();
    seedLiveScriptChannels();
    await migrateWith(m012Provider);
    raw
      .prepare(
        `UPDATE script_channels SET label_channel_name = 'Old Name', label_location_name = 'core',
           label_module_name = 'Old Module' WHERE id = 'sc-maestro'`,
      )
      .run();
    raw
      .prepare(
        `UPDATE script_channels SET label_channel_name = NULL, label_location_name = NULL,
           label_module_name = NULL WHERE id = 'sc-gpio'`,
      )
      .run();
    const warn = vi.spyOn(logger, 'warn');

    // As after a crash between up's commit and Kysely's migration record: the
    // columns exist already, so up must skip the ALTERs.
    await migration_m012.up(db);

    expect(labelsOf('sc-maestro')).toEqual({
      id: 'sc-maestro',
      label_channel_name: 'Old Name',
      label_location_name: 'core',
      label_module_name: 'Old Module',
    });
    expect(labelsOf('sc-gpio')).toEqual({
      id: 'sc-gpio',
      label_channel_name: 'Holo Light',
      label_location_name: 'body',
      label_module_name: null,
    });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('already exists'));
  });

  it('changes nothing when up runs a second time', async () => {
    await migrateWith(m011Provider);
    seedModules();
    seedLiveScriptChannels();
    await migrateWith(m012Provider);
    const before = allLabels();

    await migration_m012.up(db);

    expect(allLabels()).toEqual(before);
  });

  it('down drops the three columns', async () => {
    await migrateWith(m012Provider);

    await migration_m012.down?.(db);

    expect(labelColumnsInfo()).toEqual([]);
  });
});
