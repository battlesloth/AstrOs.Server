import { Kysely } from 'kysely';
import { Database, ScriptChannelsTable } from 'src/dal/types.js';
import { logger } from 'src/logger.js';
import { isLocationName, ModuleChannelTypes } from 'src/models/index.js';
import { ScriptChannelLabel } from 'src/models/scripts/script_channel_label.js';

/**
 * The live label of a script channel's channel, read from the module tables.
 * A label needs every row it reads: the channel and, by type, its Maestro
 * board, its UART or I2C module and its location. Undefined when one of them
 * is gone (a deleted module, or a row orphaned by a hand edit with foreign
 * keys off) or the channel type is unknown; the caller can't tell which.
 * m012_script_channel_labels backfills by the same rule, with its own frozen
 * SQL.
 */
export async function readScriptChannelLabel(
  db: Kysely<Database>,
  moduleChannelType: string,
  moduleChannelId: string,
): Promise<ScriptChannelLabel | undefined> {
  const row = await readLabelRow(db, moduleChannelType, moduleChannelId).catch((err) => {
    logger.error(
      { err, moduleChannelType, moduleChannelId },
      'readScriptChannelLabel: read failed',
    );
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

/** script_channels' three label columns (m012), as written: all three together. */
type LabelColumns = Pick<
  ScriptChannelsTable,
  'label_channel_name' | 'label_location_name' | 'label_module_name'
>;

/**
 * The label columns as read. A query must name all three, but a selectAll()
 * row leaves out the key of a column the database doesn't have (an explicit
 * select of it fails instead). The server serves such a database read-only:
 * one m012 never ran on, or one an interrupted m012 left with only some of
 * the three.
 */
type ReadLabelColumns = { [K in keyof LabelColumns]: LabelColumns[K] | undefined };

/** The stored label, or null where there is none (no label_channel_name). */
export function labelFromColumns(columns: ReadLabelColumns): ScriptChannelLabel | null {
  if (columns.label_channel_name == null) {
    return null;
  }
  return {
    channelName: columns.label_channel_name,
    locationName: isLocationName(columns.label_location_name) ? columns.label_location_name : null,
    moduleName: columns.label_module_name ?? null,
  };
}

export function labelToColumns(label: ScriptChannelLabel | null): LabelColumns {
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
