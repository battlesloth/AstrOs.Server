import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Kysely, Migrator } from 'kysely';
import { Database } from '../types.js';
import { createKyselyConnection, migrateToLatest, PRODUCTION_MIGRATIONS } from '../database.js';
import { ScriptRepository } from './script_repository.js';
import {
  BaseChannel,
  ModuleChannelTypes,
  ModuleSubType,
  ModuleType,
  Script,
  ScriptChannel,
  ScriptChannelType,
  ScriptChannelState,
} from '../../models/index.js';
import { logger } from 'src/logger.js';

// T-033: each script channel carries a label (its channel's name, location and
// module name), live wherever the channel still exists.
describe('ScriptRepository: script channel labels', () => {
  let db: Kysely<Database>;
  let raw: ReturnType<typeof createKyselyConnection>['raw'];
  let repo: ScriptRepository;

  beforeEach(async () => {
    const conn = createKyselyConnection();
    db = conn.db;
    raw = conn.raw;
    await migrateToLatest(db);
    repo = new ScriptRepository(db);
    seed();
  });

  afterEach(async () => {
    await db.destroy();
  });

  function locationId(name: string): string {
    return (raw.prepare('SELECT id FROM locations WHERE name = ?').get(name) as { id: string }).id;
  }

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
         VALUES ('maestro-ch', 'board-1', 1, 'Right Pan', 1, 1, 600, 2400, 1500, 0)`,
      )
      .run();
    raw
      .prepare(
        `INSERT INTO gpio_channels (id, location_id, channel_number, name, default_high, enabled)
         VALUES ('gpio-1', ?, 0, 'Holo Light', 0, 1)`,
      )
      .run(locationId('body'));
  }

  function channel(
    id: string,
    moduleChannelType: string,
    moduleChannelId: string,
    channelType: ScriptChannelType,
  ): ScriptChannel {
    return {
      id,
      scriptId: 's-1',
      channelType,
      parentModuleId: 'pm',
      moduleChannelId,
      moduleChannelType,
      moduleChannel: new BaseChannel('', '', '', ModuleType.none, ModuleSubType.none, false),
      maxDuration: 0,
      events: {},
      // The client's word, which the save ignores.
      label: { channelName: 'From the request', locationName: 'core', moduleName: 'Request' },
      channelState: ScriptChannelState.Ok,
    };
  }

  function script(...channels: ScriptChannel[]): Script {
    return {
      id: 's-1',
      scriptName: 'Labels',
      description: '',
      lastSaved: new Date(),
      durationDS: 0,
      playlistCount: 0,
      deploymentStatus: {},
      needsRepair: false,
      scriptChannels: channels,
    };
  }

  function storedLabel(id: string): Record<string, string | null> {
    return raw
      .prepare(
        'SELECT label_channel_name, label_location_name, label_module_name FROM script_channels WHERE id = ?',
      )
      .get(id) as Record<string, string | null>;
  }

  const MAESTRO_LABEL = {
    label_channel_name: 'Right Pan',
    label_location_name: 'dome',
    label_module_name: 'Dome Maestro',
  };

  it("saves each script channel's live label and ignores the request's", async () => {
    await repo.upsertScript(
      script(
        channel(
          'sc-maestro',
          ModuleChannelTypes.MaestroChannel,
          'maestro-ch',
          ScriptChannelType.SERVO,
        ),
        channel('sc-gpio', ModuleChannelTypes.GpioChannel, 'gpio-1', ScriptChannelType.GPIO),
      ),
    );

    expect(storedLabel('sc-maestro')).toEqual(MAESTRO_LABEL);
    expect(storedLabel('sc-gpio')).toEqual({
      label_channel_name: 'Holo Light',
      label_location_name: 'body',
      label_module_name: null,
    });
  });

  it('keeps the stored label of a script channel whose channel is gone when the script is saved again', async () => {
    const maestro = channel(
      'sc-maestro',
      ModuleChannelTypes.MaestroChannel,
      'maestro-ch',
      ScriptChannelType.SERVO,
    );
    await repo.upsertScript(script(maestro));
    // As the Modules page does, the module and its channel rows go (here by
    // cascade).
    raw.prepare("DELETE FROM uart_modules WHERE id = 'maestro-mod'").run();

    await repo.upsertScript(
      script(
        maestro,
        channel(
          'sc-never',
          ModuleChannelTypes.MaestroChannel,
          'never-existed',
          ScriptChannelType.SERVO,
        ),
      ),
    );

    expect(storedLabel('sc-maestro')).toEqual(MAESTRO_LABEL);
    expect(storedLabel('sc-never')).toEqual({
      label_channel_name: null,
      label_location_name: null,
      label_module_name: null,
    });
  });

  it('saves the label of the channel a repointed lane now names', async () => {
    await repo.upsertScript(
      script(
        channel('sc-1', ModuleChannelTypes.MaestroChannel, 'maestro-ch', ScriptChannelType.SERVO),
      ),
    );

    await repo.upsertScript(
      script(channel('sc-1', ModuleChannelTypes.GpioChannel, 'gpio-1', ScriptChannelType.GPIO)),
    );

    expect(storedLabel('sc-1')).toEqual({
      label_channel_name: 'Holo Light',
      label_location_name: 'body',
      label_module_name: null,
    });
  });

  it('getScript returns the live label after a rename, before and after a save', async () => {
    await repo.upsertScript(
      script(
        channel(
          'sc-maestro',
          ModuleChannelTypes.MaestroChannel,
          'maestro-ch',
          ScriptChannelType.SERVO,
        ),
      ),
    );
    raw.prepare("UPDATE maestro_channels SET name = 'Left Pan' WHERE id = 'maestro-ch'").run();

    const loaded = await repo.getScript('s-1');

    expect(loaded.scriptChannels[0]?.label).toEqual({
      channelName: 'Left Pan',
      locationName: 'dome',
      moduleName: 'Dome Maestro',
    });

    await repo.upsertScript(loaded);

    expect(storedLabel('sc-maestro').label_channel_name).toBe('Left Pan');
    expect((await repo.getScript('s-1')).scriptChannels[0]?.label?.channelName).toBe('Left Pan');
  });

  it('getScript falls back to the stored label when the live one has a row missing', async () => {
    await repo.upsertScript(
      script(channel('sc-gpio', ModuleChannelTypes.GpioChannel, 'gpio-1', ScriptChannelType.GPIO)),
    );
    // Orphan the GPIO channel from its location, so its row still loads but
    // the live label can't be read. Only a hand edit with foreign keys off can.
    raw.pragma('foreign_keys = OFF');
    raw.prepare("UPDATE gpio_channels SET location_id = 'gone' WHERE id = 'gpio-1'").run();
    raw.pragma('foreign_keys = ON');

    const loaded = await repo.getScript('s-1');

    expect(loaded.scriptChannels[0]?.label).toEqual({
      channelName: 'Holo Light',
      locationName: 'body',
      moduleName: null,
    });
  });

  it('getScript gives a null label when there is neither a live nor a stored one', async () => {
    await repo.upsertScript(
      script(channel('sc-gpio', ModuleChannelTypes.GpioChannel, 'gpio-1', ScriptChannelType.GPIO)),
    );
    raw
      .prepare(
        "UPDATE script_channels SET label_channel_name = NULL, label_location_name = NULL WHERE id = 'sc-gpio'",
      )
      .run();
    raw.pragma('foreign_keys = OFF');
    raw.prepare("UPDATE gpio_channels SET location_id = 'gone' WHERE id = 'gpio-1'").run();
    raw.pragma('foreign_keys = ON');

    const loaded = await repo.getScript('s-1');

    expect(loaded.scriptChannels[0]?.label).toBeNull();
  });

  it('getScript reads a stored location name that is none of body, core and dome as null', async () => {
    await repo.upsertScript(
      script(channel('sc-gpio', ModuleChannelTypes.GpioChannel, 'gpio-1', ScriptChannelType.GPIO)),
    );
    raw
      .prepare(
        "UPDATE script_channels SET label_location_name = 'Test Location' WHERE id = 'sc-gpio'",
      )
      .run();
    raw.pragma('foreign_keys = OFF');
    raw.prepare("UPDATE gpio_channels SET location_id = 'gone' WHERE id = 'gpio-1'").run();
    raw.pragma('foreign_keys = ON');

    const loaded = await repo.getScript('s-1');

    expect(loaded.scriptChannels[0]?.label).toEqual({
      channelName: 'Holo Light',
      locationName: null,
      moduleName: null,
    });
  });

  it("copy gives each copied channel its channel's live label", async () => {
    await repo.upsertScript(
      script(
        channel(
          'sc-maestro',
          ModuleChannelTypes.MaestroChannel,
          'maestro-ch',
          ScriptChannelType.SERVO,
        ),
      ),
    );
    raw.prepare("UPDATE maestro_channels SET name = 'Left Pan' WHERE id = 'maestro-ch'").run();

    const copy = await repo.copyScript('s-1');

    // copyScript's result carries no channels; read the copy's row.
    const copiedId = (
      raw.prepare('SELECT id FROM script_channels WHERE script_id = ?').get(copy.id) as {
        id: string;
      }
    ).id;
    expect(copiedId).not.toBe('sc-maestro');
    expect(storedLabel(copiedId)).toEqual({ ...MAESTRO_LABEL, label_channel_name: 'Left Pan' });
  });
});

// The server reads a database without m012's columns in its read-only modes: a
// failed backup, a failed migration restored, or an interrupted one left as it
// was (which can hold only some of the three columns). Built from the
// migrations that sort before m012.
describe('ScriptRepository: script channel labels before m012', () => {
  let db: Kysely<Database>;
  let raw: ReturnType<typeof createKyselyConnection>['raw'];

  beforeEach(async () => {
    const conn = createKyselyConnection();
    db = conn.db;
    raw = conn.raw;
    const migrations = Object.fromEntries(
      Object.entries(PRODUCTION_MIGRATIONS).filter(([name]) => name < 'm012_script_channel_labels'),
    );
    const migrator = new Migrator({
      db,
      provider: { getMigrations: async () => migrations },
    });
    raw.pragma('foreign_keys = OFF');
    try {
      expect((await migrator.migrateToLatest()).error).toBeUndefined();
    } finally {
      raw.pragma('foreign_keys = ON');
    }
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await db.destroy();
  });

  it('getScript gives a null label where the live one cannot be read', async () => {
    raw
      .prepare(
        `INSERT INTO scripts (id, name, description, last_modified, enabled, duration_ds)
         VALUES ('s-1', 's-1', '', 0, 1, 0)`,
      )
      .run();
    raw
      .prepare(
        `INSERT INTO script_channels
           (id, script_id, channel_type, parent_module_id, module_channel_id, module_channel_type)
         VALUES ('sc-1', 's-1', 1, 'pm', 'mc', 'NoSuchChannel')`,
      )
      .run();

    const loaded = await new ScriptRepository(db).getScript('s-1');

    expect(loaded.scriptChannels[0]?.label).toBeNull();
  });

  it('a save fails before writing anything, and the log names the error and the script', async () => {
    const error = vi.spyOn(logger, 'error');
    const scriptChannel: ScriptChannel = {
      id: 'sc-1',
      scriptId: 's-1',
      channelType: ScriptChannelType.SERVO,
      parentModuleId: 'pm',
      moduleChannelId: 'mc',
      moduleChannelType: 'NoSuchChannel',
      moduleChannel: new BaseChannel('', '', '', ModuleType.none, ModuleSubType.none, false),
      maxDuration: 0,
      events: {},
      label: null,
      channelState: ScriptChannelState.Ok,
    };

    await expect(
      new ScriptRepository(db).upsertScript({
        id: 's-1',
        scriptName: 'Labels',
        description: '',
        lastSaved: new Date(),
        durationDS: 0,
        playlistCount: 0,
        deploymentStatus: {},
        needsRepair: false,
        scriptChannels: [scriptChannel],
      }),
    ).rejects.toThrow('no such column');

    expect(raw.prepare('SELECT COUNT(*) AS n FROM scripts').get()).toEqual({ n: 0 });
    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({
        err: expect.objectContaining({ message: expect.stringContaining('no such column') }),
        scriptId: 's-1',
      }),
      expect.stringContaining('labelsToSave'),
    );
  });
});
