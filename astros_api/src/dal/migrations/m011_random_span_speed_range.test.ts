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
} from './index.js';
import { logger } from 'src/logger.js';

const m010Migrations: Record<string, Migration> = {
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
};

const m010Provider: MigrationProvider = new (class implements MigrationProvider {
  async getMigrations(): Promise<Record<string, Migration>> {
    return m010Migrations;
  }
})();

const m011Provider: MigrationProvider = new (class implements MigrationProvider {
  async getMigrations(): Promise<Record<string, Migration>> {
    return { ...m010Migrations, m011_random_span_speed_range: migration_m011 };
  }
})();

// A servo span as the dialog saved it before T-032.
const OLD_SERVO_SPAN = {
  channel: 3,
  isServo: true,
  minGapMs: 400,
  maxGapMs: 1500,
  minPos: 10,
  maxPos: 90,
  minMove: 20,
  maxMove: null,
  speed: 30,
  acceleration: 5,
};

// A copy of obj without the named keys.
function omit(obj: object, ...keys: string[]): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...obj };
  for (const key of keys) {
    delete copy[key];
  }
  return copy;
}

describe('m011_random_span_speed_range: a speed range for random Maestro spans', () => {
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

  function seedScript(): void {
    raw
      .prepare(
        `INSERT INTO scripts (id, name, description, last_modified, enabled, duration_ds)
         VALUES ('s-1', 's-1', '', 0, 1, 6000)`,
      )
      .run();
    raw
      .prepare(
        `INSERT INTO script_channels
           (id, script_id, channel_type, parent_module_id, module_channel_id, module_channel_type)
         VALUES ('s-1-ch', 's-1', 1, 'pm-1', 'mc-1', 'mct')`,
      )
      .run();
  }

  // Raw SQL with the data text as given, so unreadable data can be stored.
  function insertEvent(
    id: string,
    moduleType: number,
    moduleSubType: number,
    endTime: number | null,
    data: string,
  ): void {
    raw
      .prepare(
        `INSERT INTO script_events
           (id, script_id, script_channel_id, module_type, module_sub_type, time, end_time, data)
         VALUES (?, 's-1', 's-1-ch', ?, ?, 10, ?, ?)`,
      )
      .run(id, moduleType, moduleSubType, endTime, data);
  }

  // A Maestro random span: module_type 1 (UART), module_sub_type 104.
  function insertSpan(id: string, data: string): void {
    insertEvent(id, 1, 104, 100, data);
  }

  function dataOf(id: string): string {
    return (raw.prepare('SELECT data FROM script_events WHERE id = ?').get(id) as { data: string })
      .data;
  }

  it('runs right after m010_add_maestro_release_ms on a fresh database', async () => {
    await migrateToLatest(db);

    const ran = (
      raw.prepare('SELECT name FROM kysely_migration ORDER BY rowid').all() as { name: string }[]
    ).map((r) => r.name);
    expect(ran.indexOf('m011_random_span_speed_range')).toBe(
      ran.indexOf('m010_add_maestro_release_ms') + 1,
    );
  });

  it('rewrites a servo span', async () => {
    await migrateWith(m010Provider);
    seedScript();
    insertSpan('span-servo', JSON.stringify(OLD_SERVO_SPAN));
    const warnSpy = vi.spyOn(logger, 'warn');

    await migrateWith(m011Provider);

    expect(JSON.parse(dataOf('span-servo'))).toEqual({
      ...omit(OLD_SERVO_SPAN, 'speed', 'acceleration'),
      minSpeed: 30,
      maxSpeed: 30,
    });
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('defaults a missing speed', async () => {
    await migrateWith(m010Provider);
    seedScript();
    insertSpan('span-no-speed', JSON.stringify(omit(OLD_SERVO_SPAN, 'speed')));
    insertSpan('span-null-speed', JSON.stringify({ ...OLD_SERVO_SPAN, speed: null }));

    await migrateWith(m011Provider);

    for (const id of ['span-no-speed', 'span-null-speed']) {
      const data = JSON.parse(dataOf(id));
      expect(data).toMatchObject({ minSpeed: 0, maxSpeed: 0 });
      expect(data).not.toHaveProperty('speed');
      expect(data).not.toHaveProperty('acceleration');
    }
  });

  it('leaves points and GPIO spans alone', async () => {
    await migrateWith(m010Provider);
    seedScript();
    // A Maestro point event (end_time null) and a GPIO span (module_sub_type 301).
    const point = '{"channel":3,"isServo":true,"position":50,"speed":30,"acceleration":5}';
    const gpioSpan = '{"minGapMs":50,"maxGapMs":400}';
    insertEvent('point', 1, 104, null, point);
    insertEvent('gpio-span', 3, 301, 100, gpioSpan);

    await migrateWith(m011Provider);

    expect(dataOf('point')).toBe(point);
    expect(dataOf('gpio-span')).toBe(gpioSpan);
  });

  it('is safe to re-run', async () => {
    await migrateWith(m010Provider);
    seedScript();
    // A row already in the new shape: a re-run, or a row planted by hand in the new shape.
    const already = '{"channel":4,"isServo":true,"minSpeed":20,"maxSpeed":60,"speed":9}';
    // 0 and 0 (unlimited), the most common saved pair: the guard is "has the key", not truthiness.
    const alreadyZero = '{"channel":5,"isServo":true,"minSpeed":0,"maxSpeed":0,"speed":9}';
    insertSpan('span-new', already);
    insertSpan('span-zero', alreadyZero);
    insertSpan('span-old', JSON.stringify(OLD_SERVO_SPAN));

    await migrateWith(m011Provider);
    const afterFirst = dataOf('span-old');
    await migration_m011.up(db);

    expect(dataOf('span-new')).toBe(already);
    expect(dataOf('span-zero')).toBe(alreadyZero);
    expect(dataOf('span-old')).toBe(afterFirst);
    expect(JSON.parse(afterFirst)).toMatchObject({ minSpeed: 30, maxSpeed: 30 });
  });

  // The converter skips a span that breaks the speed rule, naming why; a cleanup
  // here (say, 0 for anything odd) would make it play at unlimited speed.
  it('copies a speed that breaks the rule as it is', async () => {
    await migrateWith(m010Provider);
    seedScript();
    insertSpan('span-300', JSON.stringify({ ...OLD_SERVO_SPAN, speed: 300 }));
    insertSpan('span-text', JSON.stringify({ ...OLD_SERVO_SPAN, speed: 'fast' }));

    await migrateWith(m011Provider);

    expect(JSON.parse(dataOf('span-300'))).toMatchObject({ minSpeed: 300, maxSpeed: 300 });
    expect(JSON.parse(dataOf('span-text'))).toMatchObject({ minSpeed: 'fast', maxSpeed: 'fast' });
  });

  it('skips unreadable data', async () => {
    await migrateWith(m010Provider);
    seedScript();
    insertSpan('bad-text', 'not json');
    insertSpan('bad-array', '[1]');
    insertSpan('bad-null', 'null');
    insertSpan('bad-number', '7');
    insertSpan('good', JSON.stringify(OLD_SERVO_SPAN));
    const warnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);

    await migrateWith(m011Provider);

    expect(dataOf('bad-text')).toBe('not json');
    expect(dataOf('bad-array')).toBe('[1]');
    expect(dataOf('bad-null')).toBe('null');
    expect(dataOf('bad-number')).toBe('7');
    expect(JSON.parse(dataOf('good'))).toMatchObject({ minSpeed: 30, maxSpeed: 30 });
    expect(warnSpy).toHaveBeenCalledTimes(1);
    const message = String(warnSpy.mock.calls[0][0]);
    expect(message).toContain('m011_random_span_speed_range');
    // Each row with its script, so the operator can find it, and what to do.
    for (const id of ['bad-text', 'bad-array', 'bad-null', 'bad-number']) {
      expect(message).toContain(`${id} (script s-1)`);
    }
    expect(message).toContain('fix or delete');
    expect(message).not.toContain('good');
  });

  // A failing UPDATE (disk full, I/O) must leave every row in the old shape, so
  // the T-016 restore-and-retry path starts from consistent data.
  it('rolls back every row when an update fails', async () => {
    await migrateWith(m010Provider);
    seedScript();
    insertSpan('span-a', JSON.stringify(OLD_SERVO_SPAN));
    insertSpan('span-b', JSON.stringify({ ...OLD_SERVO_SPAN, channel: 4 }));
    raw.exec(
      `CREATE TRIGGER fail_span_b BEFORE UPDATE ON script_events
       WHEN NEW.id = 'span-b' BEGIN SELECT RAISE(ABORT, 'disk full'); END`,
    );

    await expect(migration_m011.up(db)).rejects.toThrow('disk full');

    expect(JSON.parse(dataOf('span-a'))).toEqual(OLD_SERVO_SPAN);
    expect(JSON.parse(dataOf('span-b'))).toEqual({ ...OLD_SERVO_SPAN, channel: 4 });
  });

  it('down restores the old shape', async () => {
    await migrateWith(m010Provider);
    seedScript();
    insertSpan('span-down', JSON.stringify({ ...OLD_SERVO_SPAN, speed: 25 }));
    await migrateWith(m011Provider);
    expect(JSON.parse(dataOf('span-down'))).toMatchObject({ minSpeed: 25, maxSpeed: 25 });
    // A range set after the migration: down keeps its minimum as the speed.
    insertSpan('span-range', '{"channel":4,"isServo":true,"minSpeed":20,"maxSpeed":60}');
    // A span without minSpeed isn't one up wrote, so down leaves it alone.
    const foreign = JSON.stringify({ channel: 5, isServo: true, foo: 1 });
    insertSpan('span-foreign', foreign);

    const result = await new Migrator({ db, provider: m011Provider }).migrateDown();
    expect(result.error).toBeUndefined();
    expect(result.results).toEqual([
      expect.objectContaining({ migrationName: 'm011_random_span_speed_range', status: 'Success' }),
    ]);

    const data = JSON.parse(dataOf('span-down'));
    expect(data).toMatchObject({ speed: 25, acceleration: 0 });
    expect(data).not.toHaveProperty('minSpeed');
    expect(data).not.toHaveProperty('maxSpeed');
    expect(JSON.parse(dataOf('span-range'))).toEqual({
      channel: 4,
      isServo: true,
      speed: 20,
      acceleration: 0,
    });
    expect(dataOf('span-foreign')).toBe(foreign);
  });
});
