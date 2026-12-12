import { Kysely, Migration, Transaction } from 'kysely';
import { logger } from 'src/logger.js';

// Adds a label to each script channel: its channel's name, location and
// module name (`label_channel_name`, `label_location_name`,
// `label_module_name`), so the scripter's repair wizard can still name a
// channel after its module is deleted and its channel rows with it. A row has
// a label when label_channel_name is not null. Spec:
// .docs/specs/20261202-1059-scripter-repair-wizard-design.md (§ Seam session).
//
// The backfill labels every row whose label readScriptChannelLabel
// (dal/repositories/script_channel_label.ts) could read live, by the same
// rule: a label needs every row it reads, the channel and, by type, its
// Maestro board, its UART or I2C module and its location. The SQL and the
// table shapes are frozen here (M012Db), not imported: a later change to the
// repository or the live schema must not change what m012 does.
//
// A row whose channel is gone (a module deleted before 1.4.0) is left without
// a label, silently: the wizard shows what's left of it. A row left without a
// label for any other reason (an unknown module_channel_type, or a channel
// whose board, module or location row is gone) is named in one warning, and
// m012 carries on. Only a hand edit with foreign keys off can orphan a
// channel, and the boot's post-migration foreign_key_check (database.ts) then
// fails on it as after any migration: the backup is restored and the server
// stays read-only until the row is fixed. m012 adds no failure of its own.
//
// Kysely runs SQLite migrations without a transaction, so each ALTER commits
// on its own and the process can die before Kysely records m012 (m010's
// header). After an upgrade, the next boot restores the backup before
// migrating again (T-016); after a fresh install, it re-runs up on the file as
// it was left. So each ALTER is skipped when its column exists, and the
// backfill skips rows that already have a label. The backfill runs in one
// transaction: a crash leaves every row as it was, or every row it can label
// labelled.
const LABEL_COLUMNS = ['label_channel_name', 'label_location_name', 'label_module_name'];

const LOCATION_NAMES: ReadonlySet<string> = new Set(['body', 'core', 'dome']);

interface M012Db {
  script_channels: {
    id: string;
    script_id: string;
    module_channel_type: string;
    module_channel_id: string;
    label_channel_name: string | null;
    label_location_name: string | null;
    label_module_name: string | null;
  };
  locations: { id: string; name: string };
  gpio_channels: { id: string; location_id: string; name: string };
  uart_modules: { id: string; location_id: string; name: string };
  i2c_modules: { id: string; location_id: string; name: string };
  kangaroo_x2: { id: string; parent_id: string };
  maestro_boards: { id: string; parent_id: string };
  maestro_channels: { id: string; board_id: string; name: string };
}

interface Label {
  channelName: string;
  locationName: string;
  moduleName: string | null;
}

// 'gone': the channel row doesn't exist. 'unreadable': the type is unknown,
// or the channel row exists but a row the label needs doesn't.
type Lookup = Label | 'gone' | 'unreadable';

// A row from a LEFT JOIN chain: null where a joined row is missing.
interface Joined {
  channelName: string | null;
  locationName: string | null;
  moduleName: string | null;
}

function fromJoined(row: Joined | undefined, hasModule: boolean): Lookup {
  if (row === undefined) {
    return 'gone';
  }
  if (row.channelName === null || row.locationName === null) {
    return 'unreadable';
  }
  if (hasModule && row.moduleName === null) {
    return 'unreadable';
  }
  return {
    channelName: row.channelName,
    locationName: row.locationName,
    moduleName: hasModule ? row.moduleName : null,
  };
}

async function lookUp(trx: Transaction<M012Db>, type: string, id: string): Promise<Lookup> {
  switch (type) {
    case 'GpioChannel': {
      const row = await trx
        .selectFrom('gpio_channels as c')
        .leftJoin('locations as l', 'l.id', 'c.location_id')
        .select(['c.name as channelName', 'l.name as locationName'])
        .where('c.id', '=', id)
        .executeTakeFirst();
      return fromJoined(row && { ...row, moduleName: null }, false);
    }
    case 'MaestroChannel': {
      const row = await trx
        .selectFrom('maestro_channels as c')
        .leftJoin('maestro_boards as b', 'b.id', 'c.board_id')
        .leftJoin('uart_modules as m', 'm.id', 'b.parent_id')
        .leftJoin('locations as l', 'l.id', 'm.location_id')
        .select(['c.name as channelName', 'l.name as locationName', 'm.name as moduleName'])
        .where('c.id', '=', id)
        .executeTakeFirst();
      return fromJoined(row, true);
    }
    case 'KangarooX2Channel': {
      const row = await trx
        .selectFrom('kangaroo_x2 as c')
        .leftJoin('uart_modules as m', 'm.id', 'c.parent_id')
        .leftJoin('locations as l', 'l.id', 'm.location_id')
        .select(['m.name as channelName', 'l.name as locationName', 'm.name as moduleName'])
        .where('c.id', '=', id)
        .executeTakeFirst();
      return fromJoined(row, true);
    }
    // A generic serial or HCR module, and a generic I2C module, is its own
    // single channel: the channel id is the module id.
    case 'UartChannel': {
      const row = await trx
        .selectFrom('uart_modules as m')
        .leftJoin('locations as l', 'l.id', 'm.location_id')
        .select(['m.name as channelName', 'l.name as locationName', 'm.name as moduleName'])
        .where('m.id', '=', id)
        .executeTakeFirst();
      return fromJoined(row, true);
    }
    case 'I2cChannel': {
      const row = await trx
        .selectFrom('i2c_modules as m')
        .leftJoin('locations as l', 'l.id', 'm.location_id')
        .select(['m.name as channelName', 'l.name as locationName', 'm.name as moduleName'])
        .where('m.id', '=', id)
        .executeTakeFirst();
      return fromJoined(row, true);
    }
    default:
      return 'unreadable';
  }
}

interface UnlabelledRow {
  id: string;
  scriptId: string;
  type: string;
}

async function backfill(db: Kysely<M012Db>): Promise<UnlabelledRow[]> {
  const unreadable: UnlabelledRow[] = [];
  await db.transaction().execute(async (trx) => {
    const rows = await trx
      .selectFrom('script_channels')
      .select(['id', 'script_id', 'module_channel_type', 'module_channel_id'])
      .where('label_channel_name', 'is', null)
      .execute();
    for (const row of rows) {
      const found = await lookUp(trx, row.module_channel_type, row.module_channel_id);
      if (found === 'gone') {
        continue;
      }
      if (found === 'unreadable') {
        unreadable.push({ id: row.id, scriptId: row.script_id, type: row.module_channel_type });
        continue;
      }
      await trx
        .updateTable('script_channels')
        .set({
          label_channel_name: found.channelName,
          label_location_name: LOCATION_NAMES.has(found.locationName) ? found.locationName : null,
          label_module_name: found.moduleName,
        })
        .where('id', '=', row.id)
        .execute();
    }
  });
  return unreadable;
}

export const migration_m012: Migration = {
  up: async (db: Kysely<M012Db>): Promise<void> => {
    const tables = await db.introspection.getTables();
    const existing = new Set(
      tables.find((t) => t.name === 'script_channels')?.columns.map((c) => c.name) ?? [],
    );
    for (const column of LABEL_COLUMNS) {
      if (existing.has(column)) {
        logger.warn(
          `m012_script_channel_labels: script_channels.${column} already exists; skipping the ALTER`,
        );
        continue;
      }
      await db.schema.alterTable('script_channels').addColumn(column, 'text').execute();
    }

    const unreadable = await backfill(db);
    if (unreadable.length > 0) {
      const rows = unreadable
        .map((row) => `${row.id} (script ${row.scriptId}, ${row.type})`)
        .join(', ');
      logger.warn(
        `m012_script_channel_labels: left ${unreadable.length} script channel(s) without a label because a row the label needs is missing or the channel type is unknown: ${rows}`,
      );
    }
  },
  // down only drops the columns; tests use it, and production never migrates
  // down.
  down: async (db: Kysely<M012Db>): Promise<void> => {
    for (const column of LABEL_COLUMNS) {
      await db.schema.alterTable('script_channels').dropColumn(column).execute();
    }
  },
};
