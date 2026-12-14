import {
  Script,
  ScriptChannel,
  ScriptEvent,
  UploadStatus,
  DeploymentStatus,
  BaseChannel,
  ModuleChannelTypes,
  ModuleType,
  ModuleSubType,
  moduleSubTypeToScriptEventTypes,
  supportsRandomSpan,
  ModuleClassType,
  MaestroEvent,
  RandomMaestroEvent,
  MaestroChannel,
  isLocationName,
  ScriptValidationError,
  ScriptChannelState,
} from 'src/models/index.js';
import { logger } from 'src/logger.js';
import { Guid } from 'guid-typescript';
import { Database } from 'src/dal/types.js';
import { Kysely, NoResultError, Transaction } from 'kysely';
import {
  getAllActiveGpioChannels,
  getGpioModule,
  readGpioChannel,
} from './module_repositories/gpio_repository.js';
import {
  getUartModules,
  readKangarooChannel,
  readMaestroChannel,
  readUartChannel,
} from './module_repositories/uart_repository.js';
import { getI2cModules, readI2cChannel } from './module_repositories/i2c_repository.js';
import {
  labelFromColumns,
  labelToColumns,
  readScriptChannelLabel,
} from './script_channel_label.js';
import { generateShortId } from 'src/utility/short_id.js';
import { calculateLengthDS, updateScriptDuration } from 'src/scripting/script_duration.js';
import { scriptChannelState } from 'src/scripting/script_channel_state.js';
import { ScriptChannelLabel } from 'src/models/scripts/script_channel_label.js';

export class ScriptRepository {
  constructor(private readonly db: Kysely<Database>) {}

  //#region Script Create

  async upsertScript(script: Script): Promise<boolean> {
    // Before calculateLengthDS, so a bad endTime is refused for what it is
    // rather than surfacing as the duration_ds NOT NULL constraint.
    const storedChannels = await this.loadAndValidateSpanChannels(script);
    const labels = await this.labelsToSave(script);

    // always calculate duration on save to ensure it is up
    // to date with any changes to events or channels
    script.durationDS = calculateLengthDS(script);

    await this.db.transaction().execute(async (tx) => {
      await tx
        .insertInto('scripts')
        .values({
          id: script.id,
          name: script.scriptName,
          description: script.description,
          last_modified: new Date(script.lastSaved).getTime(),
          enabled: 1,
          duration_ds: script.durationDS,
        })
        .onConflict((c) =>
          c.columns(['id']).doUpdateSet((eb) => ({
            name: eb.ref('excluded.name'),
            description: eb.ref('excluded.description'),
            last_modified: Date.now(),
            enabled: 1,
            duration_ds: eb.ref('excluded.duration_ds'),
          })),
        )
        .execute()
        .catch((err) => {
          logger.error('ScriptRepository.upsertScript', err);
          throw err;
        });

      await this.deleteScriptEvents(tx, script.id);

      await this.deleteScriptChannels(tx, script.id);

      for (const ch of script.scriptChannels) {
        await this.saveScriptChannel(
          tx,
          script,
          ch,
          storedChannels.get(ch.id),
          labels.get(ch.id) ?? null,
        );
      }
    });

    return true;
  }

  //#endregion
  //#region Script Copy

  async copyScript(id: string): Promise<Script> {
    const script = await this.getScript(id);

    script.id = generateShortId('s');
    script.scriptName = script.scriptName + ' (Copy)';
    for (const ch of script.scriptChannels) {
      ch.id = Guid.create().toString();

      const events = [...Object.values(ch.events)];

      ch.events = {};
      for (const evt of events) {
        evt.id = Guid.create().toString();
        evt.scriptChannel = ch.id;
        ch.events[evt.id] = evt;
      }
    }

    script.deploymentStatus = {};
    script.lastSaved = new Date();

    updateScriptDuration(script);

    await this.upsertScript(script).catch((err: any) => {
      logger.error(`Exception saving copy script for ${id} => ${err}`);
      throw err;
    });

    const result: Script = {
      id: script.id,
      scriptName: script.scriptName,
      description: script.description,
      lastSaved: new Date(script.lastSaved),
      durationDS: script.durationDS,
      playlistCount: 0,
      deploymentStatus: {},
      scriptChannels: [],
      // the copy has the source's channels
      needsRepair: script.needsRepair,
    };

    return result;
  }

  //#endregion
  //#region Script Read

  async getScripts(): Promise<Array<Script>> {
    const scripts = await this.db
      .with('playlist_counts', (qb) =>
        qb
          .selectFrom('playlist_tracks')
          .innerJoin('playlists', 'playlists.id', 'playlist_tracks.playlist_id')
          .select([
            'playlist_tracks.track_id',
            (eb) => eb.fn.count<number>('playlists.id').distinct().as('playlist_count'),
          ])
          .where('playlist_tracks.track_type', '=', 'Script')
          .where('playlists.enabled', '=', 1)
          .groupBy('playlist_tracks.track_id'),
      )
      .selectFrom('scripts')
      .leftJoin('playlist_counts', 'playlist_counts.track_id', 'scripts.id')
      .selectAll('scripts')
      .select('playlist_counts.playlist_count')
      .where('scripts.enabled', '=', 1)
      .execute()
      .catch((err) => {
        logger.error('ScriptRepository.getScripts', err);
        throw err;
      });

    if (scripts === undefined) {
      throw 'error';
    }

    const needingRepair = await this.getScriptIdsNeedingRepair();
    // typed, not cast: a field left out (needsRepair, say) fails the build
    const result = scripts.map((scr): Script => {
      return {
        id: scr.id,
        scriptName: scr.name,
        description: scr.description,
        lastSaved: new Date(scr.last_modified),
        durationDS: scr.duration_ds,
        playlistCount: scr.playlist_count ?? 0,
        deploymentStatus: {},
        scriptChannels: [],
        needsRepair: needingRepair.has(scr.id),
      };
    });

    for (const scr of result) {
      const deployments = await this.db
        .selectFrom('script_deployments')
        .selectAll()
        .leftJoin('locations', 'locations.id', 'script_deployments.location_id')
        .select(['locations.name as location_name'])
        .where('script_id', '=', scr.id)
        .execute()
        .catch((err) => {
          logger.error('ScriptRepository.getScripts.deployments', err);
          throw err;
        });

      for (const dep of deployments) {
        // Key by the location name ('body'|'core'|'dome'), not the location_id
        // UUID: the WS update path and every frontend consumer look up
        // deploymentStatus by that name. The guard narrows location_name to a
        // LocationName and skips orphaned rows (no/unknown location) —
        // unreachable while the FK cascade holds, so log rather than fail the list.
        if (!isLocationName(dep.location_name)) {
          logger.warn(
            `ScriptRepository.getScripts: skipping deployment for script ${scr.id} — ` +
              `location_id ${dep.location_id} has no recognized location name (orphaned FK?)`,
          );
          continue;
        }
        const status: DeploymentStatus = {
          date: new Date(dep.last_deployed),
          value: UploadStatus.uploaded,
        };
        scr.deploymentStatus[dep.location_name] = status;
      }
    }

    return result;
  }

  /**
   * The ids of the enabled scripts that need repair (T-038): those with a
   * script channel whose scriptChannelState, judged against its channel as
   * stored now, isn't Ok, the rule that opens the scripter's repair wizard.
   * With scriptIds, only those scripts are asked about (an empty list asks
   * about none); without, every enabled script.
   *
   * One channel read per script channel, stopping at a script's first broken
   * one. That is acceptable at droid scale (tens of scripts, a few channels
   * each), and every load of the Scripts, Playlists and Remote Control pages
   * and of the playlist editor runs it (all but the first more than once):
   * call it once per request, never
   * once per script or per track. A read that fails other than for a missing
   * row fails the call.
   */
  async getScriptIdsNeedingRepair(scriptIds?: readonly string[]): Promise<Set<string>> {
    const result = new Set<string>();
    if (scriptIds !== undefined && scriptIds.length === 0) {
      return result;
    }

    let query = this.db
      .selectFrom('script_channels')
      .innerJoin('scripts', 'scripts.id', 'script_channels.script_id')
      .select([
        'script_channels.script_id',
        'script_channels.channel_type',
        'script_channels.module_channel_type',
        'script_channels.module_channel_id',
      ])
      .where('scripts.enabled', '=', 1);
    if (scriptIds !== undefined) {
      query = query.where('script_channels.script_id', 'in', [...scriptIds]);
    }
    const rows = await query.execute().catch((err) => {
      logger.error({ err }, 'ScriptRepository.getScriptIdsNeedingRepair');
      throw err;
    });

    for (const row of rows) {
      if (result.has(row.script_id)) continue;
      const moduleChannel = await this.readModuleChannelIfPresent(
        row.module_channel_type,
        row.module_channel_id,
      ).catch((err: unknown) => {
        // The load fails with it (an unreadable channel has no state), so
        // name the channel: the reader's own line and the route's don't.
        logger.error(
          {
            err,
            scriptId: row.script_id,
            moduleChannelType: row.module_channel_type,
            moduleChannelId: row.module_channel_id,
          },
          'ScriptRepository.getScriptIdsNeedingRepair: channel read failed',
        );
        throw err;
      });
      if (scriptChannelState(row.channel_type, moduleChannel) !== ScriptChannelState.Ok) {
        result.add(row.script_id);
      }
    }

    return result;
  }

  /**
   * The script with its channels and events, each channel's channelState set.
   * Throws NoResultError if a script channel's channel row is gone, so Run
   * and Copy never act on a script whose module was deleted. (The upload's
   * converter loads with getScriptAllowingMissing, to refuse such a channel
   * as SCRIPT_CHANNEL_NEEDS_REPAIR.) A channel of a type the server doesn't
   * load (only a hand edit makes one) still loads, as Missing, with its spans
   * dropped.
   */
  async getScript(id: string): Promise<Script> {
    return this.loadScript(id, false);
  }

  /**
   * getScript for the scripter's load (GET /api/scripts?id=) and the upload's
   * converter, which refuses a channel that needs repair (T-037): a script
   * channel whose channel row is gone is returned rather than thrown, with
   * channelState Missing, the placeholder moduleChannel, its stored label (or
   * null) and its events as stored: a span is kept whatever its sub-type,
   * unless that sub-type has no span payload. A channel of a type the server
   * doesn't load (the load can't tell whether its row is gone) loads as
   * getScript loads it. Any other read failure still throws.
   */
  async getScriptAllowingMissing(id: string): Promise<Script> {
    return this.loadScript(id, true);
  }

  private async loadScript(id: string, allowMissing: boolean): Promise<Script> {
    const script = await this.db
      .selectFrom('scripts')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirstOrThrow()
      .catch((err) => {
        logger.error('ScriptRepository.loadScript', err);
        throw err;
      });

    const result: Script = {
      id: script.id,
      scriptName: script.name,
      description: script.description,
      lastSaved: new Date(script.last_modified),
      durationDS: script.duration_ds,
      playlistCount: 0,
      deploymentStatus: {},
      scriptChannels: [],
      needsRepair: false,
    };

    const deployments = await this.db
      .selectFrom('script_deployments')
      .selectAll()
      .leftJoin('locations', 'locations.id', 'script_deployments.location_id')
      .select(['locations.name as location_name'])
      .where('script_id', '=', id)
      .execute()
      .catch((err) => {
        logger.error('ScriptRepository.loadScript.deployments', err);
        throw err;
      });

    for (const dep of deployments) {
      // Key by the location name ('body'|'core'|'dome'), not the location_id
      // UUID — see getScripts() above. Skip orphaned/unknown-location rows.
      if (!isLocationName(dep.location_name)) {
        logger.warn(
          `ScriptRepository.loadScript: skipping deployment for script ${id} — ` +
            `location_id ${dep.location_id} has no recognized location name (orphaned FK?)`,
        );
        continue;
      }
      const status: DeploymentStatus = {
        date: new Date(dep.last_deployed),
        value: UploadStatus.uploaded,
      };
      result.deploymentStatus[dep.location_name] = status;
    }

    result.scriptChannels = await this.readScriptChannels(id, allowMissing);
    result.needsRepair = result.scriptChannels.some(
      (ch) => ch.channelState !== ScriptChannelState.Ok,
    );

    // Must run after readScriptChannels — calculateLengthDS reads the events.
    // Defensive: upsertScript always stores a valid value and migration_8
    // corrects older rows, so a replacement here means a row was written some
    // other way. getScriptDurationsDS returns the raw column, so log it.
    const storedDurationDS = result.durationDS;
    updateScriptDuration(result);
    if (result.durationDS !== storedDurationDS) {
      logger.warn(
        `ScriptRepository.loadScript: script ${id} has invalid stored duration_ds ${storedDurationDS}; ` +
          `recomputed ${result.durationDS} (not written back)`,
      );
    }

    return result;
  }

  /**
   * Map of script id → recorded duration (deciseconds) for every script.
   * Returns the raw column: unlike getScript, an invalid stored value is not
   * recomputed. Used by the playlist converter to give a Script track its
   * runtime (up to its latest span end or point-event start; see calculateLengthDS) —
   * playlist track rows carry no usable duration for scripts (no editor
   * control), so the queue would otherwise treat scripts as instantaneous.
   * Intentionally unfiltered (no `enabled = 1`) so a still-referenced script's
   * duration resolves even if the script was soft-disabled.
   */
  async getScriptDurationsDS(): Promise<Map<string, number>> {
    const rows = await this.db
      .selectFrom('scripts')
      .select(['id', 'duration_ds'])
      .execute()
      .catch((err) => {
        logger.error('ScriptRepository.getScriptDurationsDS', err);
        throw err;
      });

    return new Map(rows.map((r) => [r.id, r.duration_ds]));
  }

  //#endregion
  //#region Script Delete

  async deleteScript(id: string): Promise<boolean> {
    await this.db.transaction().execute(async (tx) => {
      await tx
        .updateTable('scripts')
        .set('enabled', 0)
        .where('id', '=', id)
        .executeTakeFirstOrThrow()
        .catch((err) => {
          logger.error('ScriptRepository.deleteScript', err);
          throw err;
        });

      await tx
        .deleteFrom('playlist_tracks')
        .where('track_type', '=', 'Script')
        .where('track_id', '=', id)
        .execute()
        .catch((err) => {
          logger.error('ScriptRepository.deleteScript.playlistTracks', err);
          throw err;
        });
    });

    return true;
  }

  //#endregion

  //#region Channels Create

  /**
   * Each script channel's label to save, keyed by script channel id: its
   * channel's live label, or, where that can't be read (the channel is gone,
   * orphaned, or of an unknown type), the label already stored under the same
   * script channel id, or null. The request's label is never used. Reads
   * through this.db before upsertScript's transaction, as
   * loadAndValidateSpanChannels does.
   */
  private async labelsToSave(script: Script): Promise<Map<string, ScriptChannelLabel | null>> {
    const storedRows = await this.db
      .selectFrom('script_channels')
      .select(['id', 'label_channel_name', 'label_location_name', 'label_module_name'])
      .where('script_id', '=', script.id)
      .execute()
      .catch((err) => {
        logger.error(
          { err, scriptId: script.id },
          'ScriptRepository.labelsToSave: stored-label read failed',
        );
        throw err;
      });
    const stored = new Map(storedRows.map((row) => [row.id, labelFromColumns(row)]));

    const result = new Map<string, ScriptChannelLabel | null>();
    for (const ch of script.scriptChannels) {
      const live = await readScriptChannelLabel(this.db, ch.moduleChannelType, ch.moduleChannelId);
      result.set(ch.id, live ?? stored.get(ch.id) ?? null);
    }
    return result;
  }

  // storedChannel: the channel as stored, loaded for validation when the
  // script channel holds a span; undefined otherwise.
  private async saveScriptChannel(
    tx: Transaction<Database>,
    script: Script,
    ch: ScriptChannel,
    storedChannel: BaseChannel | undefined,
    label: ScriptChannelLabel | null,
  ) {
    await tx
      .insertInto('script_channels')
      .values({
        id: ch.id,
        script_id: script.id,
        channel_type: ch.channelType,
        parent_module_id: ch.parentModuleId,
        module_channel_id: ch.moduleChannelId,
        module_channel_type: ch.moduleChannelType,
        ...labelToColumns(label),
      })
      .execute()
      .catch((err) => {
        logger.error('ScriptRepository.saveScriptChannel', err);
        throw err;
      });

    for (const key in ch.events) {
      const evt = ch.events[key] as ScriptEvent;

      // set the channel number for Maestro events
      // we do this here because the channel can be changed in the UI
      // and it's simpler to do it here than in the UI
      if (ch.moduleChannelType === ModuleChannelTypes.MaestroChannel) {
        const e = evt.event as MaestroEvent | RandomMaestroEvent;
        const c = ch.moduleChannel as MaestroChannel;
        e.channel = c.channelNumber;
        // A span's isServo is a copy of the channel's setting: refresh it from
        // the stored channel, since the request's is the client's word. A
        // point MaestroEvent keeps its own.
        if (evt.endTime != null) {
          // loadAndValidateSpanChannels loads a MaestroChannel for every span
          // on a MaestroChannel script channel, or refuses the span. Only two
          // script channels sharing an id (the map is keyed by it) get here
          // without one; that save fails here or on the script_channels.id
          // primary key, and either way the transaction rolls back. Never
          // store a stale copy silently.
          if (!(storedChannel instanceof MaestroChannel)) {
            throw new Error(
              `ScriptRepository.saveScriptChannel: no stored MaestroChannel for span ${evt.id} on channel ${ch.id}`,
            );
          }
          e.isServo = storedChannel.isServo;
        }
        evt.event = e;
      }

      await this.saveScriptEvent(tx, script.id, ch.id, evt);
    }
  }

  //#endregion

  //#region Channels Read

  // allowMissing (the scripter's load and the upload's converter) does two
  // things for a script channel whose channel row is gone: it is returned (as
  // Missing) rather than failing the load with NoResultError, and its spans
  // are judged by their own sub-type. A channel of a type the server doesn't
  // load is Missing under either load, its spans compared with none.
  private async readScriptChannels(
    scriptId: string,
    allowMissing: boolean,
  ): Promise<Array<ScriptChannel>> {
    const result = new Array<ScriptChannel>();

    const channels = await this.db
      .selectFrom('script_channels')
      .selectAll()
      .where('script_id', '=', scriptId)
      .execute()
      .catch((err) => {
        logger.error('ScriptRepository.readScriptChannels', err);
        throw err;
      });

    for (const ch of channels) {
      const moduleChannel = allowMissing
        ? await this.readModuleChannelIfPresent(ch.module_channel_type, ch.module_channel_id)
        : await this.readModuleChannel(ch.module_channel_type, ch.module_channel_id);
      if (moduleChannel === undefined) {
        logger.warn(
          {
            scriptId,
            scriptChannelId: ch.id,
            moduleChannelType: ch.module_channel_type,
            moduleChannelId: ch.module_channel_id,
          },
          'ScriptRepository.readScriptChannels: channel row gone or type unknown; loaded as missing',
        );
      }

      const channel: ScriptChannel = {
        id: ch.id,
        scriptId: ch.script_id,
        channelType: ch.channel_type,
        parentModuleId: ch.parent_module_id,
        moduleChannelId: ch.module_channel_id,
        moduleChannelType: ch.module_channel_type,
        moduleChannel: moduleChannel ?? missingChannelPlaceholder(),
        maxDuration: 0,
        events: {},
        label:
          (await readScriptChannelLabel(this.db, ch.module_channel_type, ch.module_channel_id)) ??
          labelFromColumns(ch),
        // the reader's result, never channel.moduleChannel: the Missing
        // placeholder would read as Ok
        channelState: scriptChannelState(ch.channel_type, moduleChannel),
      };

      // The sub-type a span must match. A channel whose row is gone (only the
      // allowMissing load returns one) has no sub-type, so its spans are
      // judged by their own; a type with no reader gets ModuleSubType.none, so
      // its spans are dropped.
      let spanSubType: ModuleSubType | undefined;
      if (moduleChannel !== undefined) {
        spanSubType = moduleChannel.moduleSubType;
      } else if (!CHANNEL_READERS.has(ch.module_channel_type)) {
        spanSubType = ModuleSubType.none;
      }
      channel.events = await this.readScriptEvents(scriptId, ch.id, spanSubType);

      result.push(channel);
    }

    return result;
  }

  // undefined for a type with no reader (CHANNEL_READERS); a missing row
  // throws NoResultError.
  private async readModuleChannel(
    moduleChannelType: string,
    moduleChannelId: string,
  ): Promise<BaseChannel | undefined> {
    return CHANNEL_READERS.get(moduleChannelType)?.(this.db, moduleChannelId);
  }

  // readModuleChannel with a missing row read as undefined; any other failure
  // still throws.
  private async readModuleChannelIfPresent(
    moduleChannelType: string,
    moduleChannelId: string,
  ): Promise<BaseChannel | undefined> {
    return this.readModuleChannel(moduleChannelType, moduleChannelId).catch((err: unknown) => {
      if (err instanceof NoResultError) return undefined;
      throw err;
    });
  }

  /**
   * Loads the stored channel of each script channel that holds a span, keyed
   * by script channel id, then runs validateScriptSpans against them. The
   * result is saveScriptChannel's only source of stored channels, so a save
   * can't skip the validation. Reads through this.db before upsertScript's
   * transaction (inside it, SQLite's one connection belongs to the
   * transaction). A channel that is not in the database, or whose
   * moduleChannelType is unknown, is left out (rule 2's "not found").
   */
  private async loadAndValidateSpanChannels(
    script: Script,
  ): Promise<ReadonlyMap<string, BaseChannel>> {
    const result = new Map<string, BaseChannel>();

    for (const ch of script.scriptChannels) {
      if (!holdsSpan(ch)) continue;

      // Only a missing row means "not found"; any other failure stays a 500.
      const moduleChannel = await this.readModuleChannelIfPresent(
        ch.moduleChannelType,
        ch.moduleChannelId,
      );
      if (moduleChannel !== undefined) {
        result.set(ch.id, moduleChannel);
      }
    }

    validateScriptSpans(
      script,
      new Map([...result].map(([id, channel]) => [id, channel.moduleSubType])),
    );
    return result;
  }

  async getGpioChannelMap(): Promise<Map<string, number>> {
    const result = new Map<string, number>();

    const gpioChannels = await getAllActiveGpioChannels(this.db);

    for (const gpio of gpioChannels) {
      result.set(gpio.id, gpio.channelNumber);
    }

    return result;
  }
  //#endregion

  //#region Channels Delete

  private async deleteScriptChannels(trx: Transaction<Database>, scriptId: string) {
    await trx
      .deleteFrom('script_channels')
      .where('script_id', '=', scriptId)
      .execute()
      .catch((err) => {
        logger.error('ScriptRepository.deleteScriptChannels', err);
        throw err;
      });
  }

  //#endregion

  //#region Events Create

  private async saveScriptEvent(
    tx: Transaction<Database>,
    scriptId: string,
    channelId: string,
    evt: ScriptEvent,
  ) {
    // No checks here: upsertScript validates every span before its transaction.
    await tx
      .insertInto('script_events')
      .values({
        id: evt.id,
        script_id: scriptId,
        script_channel_id: channelId,
        module_type: evt.moduleType,
        module_sub_type: evt.moduleSubType,
        time: toStoredDs(evt.time),
        // == null: a client that omits endTime saves a point event
        end_time: evt.endTime == null ? null : toStoredDs(evt.endTime),
        data: JSON.stringify(evt.event),
      })
      .execute()
      .catch((err) => {
        logger.error('ScriptRepository.saveScriptEvent', err);
        throw err;
      });
  }

  //#endregion

  //#region Events Read

  // channelSubType: undefined when the allowMissing load found the channel's
  // row gone, so a span is judged by its own sub-type alone.
  private async readScriptEvents(
    scriptId: string,
    channelId: string,
    channelSubType: ModuleSubType | undefined,
  ): Promise<Record<string, ScriptEvent>> {
    const result = {} as Record<string, ScriptEvent>;

    const events = await this.db
      .selectFrom('script_events')
      .selectAll()
      .where('script_id', '=', scriptId)
      .where('script_channel_id', '=', channelId)
      .execute()
      .catch((err) => {
        logger.error('ScriptRepository.readScriptEvents', err);
        throw err;
      });

    for (const evt of events) {
      const subtype = evt.module_sub_type !== null ? evt.module_sub_type : ModuleSubType.none;
      // A database still at migration 8 (BACKUP_FAILED, or a failed migration
      // restored) has no end_time column and yields undefined: a point event.
      const endTimeDs = evt.end_time ?? null;

      // Only a hand edit, or a save from before validateScriptSpans existed,
      // can store a span on a sub-type without a span payload, or on one that
      // is not its channel's (validateScriptSpans refuses both).
      // Leave it out so neither the editor nor the converter sees it; the
      // editor's next save removes the row. The second check needs the
      // channel's sub-type, so the allowMissing load skips it for a channel
      // whose row is gone (channelSubType undefined). Parsing it first makes an unknown
      // sub-type or unreadable data fail the read, as for a point row, rather
      // than be dropped.
      if (endTimeDs !== null && !supportsRandomSpan(subtype)) {
        moduleSubTypeToScriptEventTypes(subtype, evt.data);
        logger.warn(
          `ScriptRepository.readScriptEvents: dropping random span ${evt.id} on channel ${evt.script_channel_id} in script ${scriptId} ` +
            `(time ${evt.time}, end_time ${endTimeDs}, data ${evt.data}): moduleSubType ${subtype} has no span payload; ` +
            'the row is deleted when this script is next saved',
        );
        continue;
      }
      if (endTimeDs !== null && channelSubType !== undefined && subtype !== channelSubType) {
        moduleSubTypeToScriptEventTypes(subtype, evt.data, true);
        logger.warn(
          `ScriptRepository.readScriptEvents: dropping random span ${evt.id} on channel ${evt.script_channel_id} in script ${scriptId} ` +
            `(time ${evt.time}, end_time ${endTimeDs}, data ${evt.data}): moduleSubType ${subtype} does not match its channel's (${channelSubType}); ` +
            'the row is deleted when this script is next saved',
        );
        continue;
      }

      const scriptEventType = moduleSubTypeToScriptEventTypes(
        subtype,
        evt.data,
        endTimeDs !== null,
      );

      const event: ScriptEvent = {
        id: evt.id,
        scriptChannel: evt.script_channel_id,
        moduleType: evt.module_type,
        moduleSubType: subtype,
        time: evt.time / 10, // stored as integer scaled storage to 0.1s
        endTime: endTimeDs === null ? null : endTimeDs / 10,
        event: scriptEventType,
      };

      result[event.id] = event;
    }

    return result;
  }

  //#endregion

  //#region Events Delete

  private async deleteScriptEvents(trx: Transaction<Database>, scriptId: string) {
    await trx
      .deleteFrom('script_events')
      .where('script_id', '=', scriptId)
      .execute()
      .catch((err) => {
        logger.error('ScriptRepository.deleteScriptEvents', err);
        throw err;
      });
  }

  //#endregion

  //#region Script Uploads
  async updateScriptControllerUploaded(
    scriptId: string,
    locationId: string,
    dateTime: Date,
  ): Promise<boolean> {
    await this.db
      .insertInto('script_deployments')
      .values({
        script_id: scriptId,
        location_id: locationId,
        last_deployed: new Date(dateTime).getTime(),
      })
      .onConflict((c) =>
        c.columns(['script_id', 'location_id']).doUpdateSet((_) => ({
          last_deployed: new Date(dateTime).getTime(),
        })),
      )
      .executeTakeFirstOrThrow()
      .catch((err) => {
        logger.error('ScriptRepository.updateScriptControllerUploaded', err);
        throw err;
      });

    return true;
  }

  async getLastScriptUploadedDate(scriptId: string, locationId: string): Promise<Date> {
    let result = new Date('1970-01-01T00:00:00.000Z');

    const deployment = await this.db
      .selectFrom('script_deployments')
      .select('last_deployed')
      .where('script_id', '=', scriptId)
      .where('location_id', '=', locationId)
      .executeTakeFirst()
      .catch((err) => {
        logger.error('ScriptRepository.getLastScriptUploadedDate', err);
        throw err;
      });

    if (deployment !== undefined) {
      result = new Date(deployment.last_deployed);
    }

    return result;
  }

  //#endregion

  //#region Utility

  public async getModules(): Promise<Map<string, ModuleClassType>> {
    const result = new Map<string, ModuleClassType>();

    const locations = await this.db
      .selectFrom('locations')
      .selectAll()
      .execute()
      .catch((err) => {
        logger.error('ScriptRepository.getModules.locations', err);
        throw err;
      });

    for (const loc of locations) {
      const gpioModules = await getGpioModule(this.db, loc.id);
      result.set(loc.id, gpioModules);

      const uartModules = await getUartModules(this.db, loc.id);
      for (const uart of uartModules) {
        result.set(uart.id, uart);
      }

      const i2cModules = await getI2cModules(this.db, loc.id);
      for (const i2c of i2cModules) {
        result.set(i2c.id, i2c);
      }
    }

    return result;
  }

  public async getLocationIds(): Promise<Array<string>> {
    const locations = await this.db
      .selectFrom('locations')
      .select('id')
      .execute()
      .catch((err) => {
        logger.error('ScriptRepository.getLocationIds', err);
        throw err;
      });

    return locations.map((loc) => loc.id);
  }

  //#endregion
}

// The reader of each module channel type the server loads. Any other type
// (only a hand edit makes one; PwmChannel has none, and the scripter offers no
// PWM channel today) reads as Missing.
const CHANNEL_READERS: ReadonlyMap<
  string,
  (db: Kysely<Database>, id: string) => Promise<BaseChannel>
> = new Map([
  [ModuleChannelTypes.GpioChannel, readGpioChannel],
  [ModuleChannelTypes.MaestroChannel, readMaestroChannel],
  [ModuleChannelTypes.KangarooX2Channel, readKangarooChannel],
  [ModuleChannelTypes.UartChannel, readUartChannel],
  [ModuleChannelTypes.I2cChannel, readI2cChannel],
]);

// The moduleChannel of a script channel the load couldn't read (channelState
// Missing). A fresh one each time: BaseChannel is mutable.
function missingChannelPlaceholder(): BaseChannel {
  return new BaseChannel('', '', '', ModuleType.none, ModuleSubType.none, false);
}

// The scripter's timeline length (TIMELINE_DURATION_SECONDS in
// astros_vue/src/composables/timelineConstants.ts): a span must lie inside it.
const TIMELINE_DURATION_SECONDS = 600;

// Event times are stored in whole deciseconds. Validation uses the same
// rounding, so it judges exactly what will be stored.
function toStoredDs(seconds: number): number {
  return Math.round(seconds * 10);
}

// Number() and String() for a value from the untyped request body. Both throw
// on a JSON object with a "toString" key (its value can't be callable), or an
// array holding one, which would turn a refusal into a 500. toNumber makes that
// NaN, as Number({}) is; toText shows its JSON, which can't throw for parsed
// JSON.
function toNumber(value: unknown): number {
  try {
    return Number(value);
  } catch {
    return NaN;
  }
}

function toText(value: unknown): string {
  try {
    return String(value);
  } catch {
    return JSON.stringify(value);
  }
}

// Whether validateScriptSpans needs ch's stored channel. A span whose sub-type
// has no span support fails rule 1 before its channel is read, so it isn't
// looked up; any other span the validator checks must be, or it is refused
// as "channel not found".
function holdsSpan(ch: ScriptChannel): boolean {
  for (const key in ch.events) {
    const evt = ch.events[key];
    if (evt.endTime != null && supportsRandomSpan(evt.moduleSubType)) return true;
  }
  return false;
}

/**
 * Throws ScriptValidationError for the first span (endTime != null) that
 * breaks a rule, in the order spanProblem checks them, after logging the
 * refusal at error. `channelSubTypes` maps a script channel's id to its
 * channel's sub-type as stored in the database; a missing entry means the
 * channel was not found. Point events are never checked.
 *
 * Exported for tests. Production code validates through upsertScript, which
 * builds `channelSubTypes` from the channels it loads.
 */
export function validateScriptSpans(
  script: Script,
  channelSubTypes: ReadonlyMap<string, ModuleSubType>,
): void {
  for (const ch of script.scriptChannels) {
    for (const key in ch.events) {
      const evt = ch.events[key];
      if (evt.endTime == null) continue;

      const problem = spanProblem(evt, ch, channelSubTypes.get(ch.id));
      if (problem !== undefined) {
        logger.error(
          `ScriptRepository.validateScriptSpans: refusing event ${toText(evt.id)} on channel ${toText(ch.id)} in script ${toText(script.id)}: ${problem}`,
        );
        throw new ScriptValidationError(problem);
      }
    }
  }
}

// time and endTime are typed unknown: the request body is untyped JSON, so
// they can be anything.
function spanProblem(
  evt: Pick<ScriptEvent, 'moduleSubType'> & { time: unknown; endTime: unknown },
  ch: ScriptChannel,
  channelSubType: ModuleSubType | undefined,
): string | undefined {
  const { moduleSubType, time, endTime } = evt;

  // 1. A sub-type with span support.
  if (!supportsRandomSpan(moduleSubType)) {
    return `Random span not supported for moduleSubType: ${toText(moduleSubType)}`;
  }
  // 2. Its channel's stored sub-type.
  if (channelSubType === undefined) {
    return `Random span channel not found: ${toText(ch.moduleChannelType)} ${toText(ch.moduleChannelId)}`;
  }
  if (moduleSubType !== channelSubType) {
    return `Random span moduleSubType ${moduleSubType} does not match its channel's (${channelSubType})`;
  }
  // 3. A finite endTime.
  if (typeof endTime !== 'number' || !Number.isFinite(endTime)) {
    return `Random span endTime must be a finite number, got ${JSON.stringify(endTime)}`;
  }
  // 4 and 5 judge the times as stored, so a span can't be saved in a form its
  // next save refuses (0.05 → 0.14 s stores as 0.1 → 0.1).
  const storedTime = toStoredDs(toNumber(time)) / 10;
  const storedEnd = toStoredDs(endTime) / 10;
  // 4. Ends after it starts. Negated so a NaN time fails here.
  if (!(storedEnd > storedTime)) {
    return `Random span endTime must be after its time (${storedTime} s), got ${storedEnd} s`;
  }
  // 5. Inside the timeline.
  if (typeof time !== 'number' || !(storedTime >= 0) || storedEnd > TIMELINE_DURATION_SECONDS) {
    return `Random span must lie between 0 and ${TIMELINE_DURATION_SECONDS} s, got ${storedTime} to ${storedEnd} s`;
  }
  return undefined;
}
