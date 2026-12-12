import { Kysely } from 'kysely';
import { Database } from 'src/dal/types.js';
import { logger } from 'src/logger.js';
import { isLocationName, ModuleChannelTypes } from 'src/models/index.js';
import { ScriptChannelLabel } from 'src/models/scripts/script_channel_label.js';

/**
 * The live label of a script channel's channel, read from the module tables.
 * A label needs every row it reads: the channel, and where the table names
 * them, its module and its location. Undefined when one of them is gone (a
 * deleted module, or a row orphaned by a hand edit with foreign keys off) or
 * the channel type is unknown. m012_script_channel_labels backfills by the
 * same rule, with its own frozen SQL.
 */
export async function readScriptChannelLabel(
  db: Kysely<Database>,
  moduleChannelType: string,
  moduleChannelId: string,
): Promise<ScriptChannelLabel | undefined> {
  const row = await readLabelRow(db, moduleChannelType, moduleChannelId).catch((err) => {
    logger.error('readScriptChannelLabel', err);
    throw err;
  });
  if (row === undefined) {
    return undefined;
  }
  return {
    channelName: row.channelName,
    locationName: isLocationName(row.locationName) ? row.locationName : null,
    moduleName: row.moduleName,
  };
}

/**
 * script_channels' three label columns (m012). Each is undefined when read from
 * a database that hasn't run m012, which the server opens read-only after a
 * failed backup or a failed migration restored.
 */
export interface ScriptChannelLabelColumns {
  label_channel_name?: string | null;
  label_location_name?: string | null;
  label_module_name?: string | null;
}

/** The stored label, or null where there is none (no label_channel_name). */
export function labelFromColumns(columns: ScriptChannelLabelColumns): ScriptChannelLabel | null {
  if (columns.label_channel_name == null) {
    return null;
  }
  return {
    channelName: columns.label_channel_name,
    locationName: isLocationName(columns.label_location_name) ? columns.label_location_name : null,
    moduleName: columns.label_module_name ?? null,
  };
}

export function labelToColumns(label: ScriptChannelLabel | null): ScriptChannelLabelColumns {
  return {
    label_channel_name: label?.channelName ?? null,
    label_location_name: label?.locationName ?? null,
    label_module_name: label?.moduleName ?? null,
  };
}

interface LabelRow {
  channelName: string;
  locationName: string;
  moduleName: string | null;
}

async function readLabelRow(
  db: Kysely<Database>,
  moduleChannelType: string,
  id: string,
): Promise<LabelRow | undefined> {
  switch (moduleChannelType) {
    case ModuleChannelTypes.GpioChannel: {
      const row = await db
        .selectFrom('gpio_channels as c')
        .innerJoin('locations as l', 'l.id', 'c.location_id')
        .select(['c.name as channelName', 'l.name as locationName'])
        .where('c.id', '=', id)
        .executeTakeFirst();
      return row && { ...row, moduleName: null };
    }
    case ModuleChannelTypes.MaestroChannel:
      return db
        .selectFrom('maestro_channels as c')
        .innerJoin('maestro_boards as b', 'b.id', 'c.board_id')
        .innerJoin('uart_modules as m', 'm.id', 'b.parent_id')
        .innerJoin('locations as l', 'l.id', 'm.location_id')
        .select(['c.name as channelName', 'l.name as locationName', 'm.name as moduleName'])
        .where('c.id', '=', id)
        .executeTakeFirst();
    case ModuleChannelTypes.KangarooX2Channel:
      return db
        .selectFrom('kangaroo_x2 as c')
        .innerJoin('uart_modules as m', 'm.id', 'c.parent_id')
        .innerJoin('locations as l', 'l.id', 'm.location_id')
        .select(['m.name as channelName', 'l.name as locationName', 'm.name as moduleName'])
        .where('c.id', '=', id)
        .executeTakeFirst();
    // A generic serial or HCR module, and a generic I2C module, is its own
    // single channel: the channel id is the module id.
    case ModuleChannelTypes.UartChannel:
      return db
        .selectFrom('uart_modules as m')
        .innerJoin('locations as l', 'l.id', 'm.location_id')
        .select(['m.name as channelName', 'l.name as locationName', 'm.name as moduleName'])
        .where('m.id', '=', id)
        .executeTakeFirst();
    case ModuleChannelTypes.I2cChannel:
      return db
        .selectFrom('i2c_modules as m')
        .innerJoin('locations as l', 'l.id', 'm.location_id')
        .select(['m.name as channelName', 'l.name as locationName', 'm.name as moduleName'])
        .where('m.id', '=', id)
        .executeTakeFirst();
    default:
      return undefined;
  }
}
