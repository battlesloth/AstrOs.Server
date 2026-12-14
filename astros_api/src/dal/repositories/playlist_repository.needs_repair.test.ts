import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Kysely } from 'kysely';
import { v4 as uuid } from 'uuid';
import { Database } from '../types.js';
import { createKyselyConnection, migrateToLatest } from '../database.js';
import { PlaylistRepository } from './playlist_repository.js';
import { ScriptRepository } from './script_repository.js';
import { Playlist } from '../../models/playlists/playlist.js';
import { PlaylistTrack } from '../../models/playlists/playlistTrack.js';
import { PlaylistType } from '../../models/playlists/playlistType.js';
import { TrackType } from '../../models/playlists/trackType.js';
import {
  GpioChannel,
  ModuleChannelTypes,
  ScriptChannelState,
  ScriptChannelType,
} from '../../models/index.js';
import { logger } from 'src/logger.js';
// The specifier playlist_repository.ts imports: under vitest a relative import
// can load a second module instance, and a prototype spy on it would never
// apply.
import { ScriptRepository as ImportedScriptRepository } from 'src/dal/repositories/script_repository.js';

// T-038: a playlist needs repair when it plays a script that does, directly
// or through a nested Playlist track.
describe('PlaylistRepository: needsRepair', () => {
  let db: Kysely<Database>;
  let raw: ReturnType<typeof createKyselyConnection>['raw'];
  let playlists: PlaylistRepository;

  beforeEach(async () => {
    vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    const conn = createKyselyConnection();
    db = conn.db;
    raw = conn.raw;
    await migrateToLatest(db);
    playlists = new PlaylistRepository(db);

    await seedScripts();
    await save('p-direct', [script('s-broken')]);
    await save('p-ok', [script('s-ok'), wait()]);
    await save('p-nested', [script('s-ok'), playlist('p-direct')]);
    await save('p-deep', [playlist('p-nested')]);
    await save('p-empty', []);
    // a nested playlist that was deleted plays nothing (the converter skips it)
    await save('p-gone', [script('s-broken')]);
    await save('p-gone-parent', [playlist('p-gone')]);
    await playlists.deletePlaylist('p-gone');

    // Breaks s-broken's only channel, as the Modules page would.
    raw.prepare("UPDATE gpio_channels SET enabled = 0 WHERE id = 'gpio-broken'").run();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await db.destroy();
  });

  const EXPECTED = {
    'p-direct': true,
    'p-ok': false,
    'p-nested': true,
    'p-deep': true,
    'p-empty': false,
    'p-gone-parent': false,
  };

  // Two scripts, each with one body GPIO channel.
  async function seedScripts(): Promise<void> {
    const body = (
      raw.prepare("SELECT id FROM locations WHERE name = 'body'").get() as { id: string }
    ).id;
    raw
      .prepare(
        `INSERT INTO gpio_channels (id, location_id, channel_number, name, default_high, enabled)
         VALUES ('gpio-ok', ?, 0, 'Holo Light', 0, 1), ('gpio-broken', ?, 1, 'Logic', 0, 1)`,
      )
      .run(body, body);
    const scripts = new ScriptRepository(db);
    for (const [scriptId, channelId] of [
      ['s-ok', 'gpio-ok'],
      ['s-broken', 'gpio-broken'],
    ]) {
      const channel = new GpioChannel(channelId, body, 0, true, channelId, false);
      await scripts.upsertScript({
        id: scriptId,
        scriptName: scriptId,
        description: '',
        lastSaved: new Date(),
        durationDS: 0,
        playlistCount: 0,
        deploymentStatus: {},
        needsRepair: false,
        scriptChannels: [
          {
            id: `sc-${scriptId}`,
            scriptId,
            channelType: ScriptChannelType.GPIO,
            parentModuleId: body,
            moduleChannelId: channelId,
            moduleChannelType: ModuleChannelTypes.GpioChannel,
            moduleChannel: channel,
            maxDuration: 0,
            events: {},
            label: null,
            channelState: ScriptChannelState.Ok,
          },
        ],
      });
    }
  }

  type TrackSpec = Pick<PlaylistTrack, 'trackType' | 'trackId'>;

  function script(trackId: string): TrackSpec {
    return { trackType: TrackType.Script, trackId };
  }

  function playlist(trackId: string): TrackSpec {
    return { trackType: TrackType.Playlist, trackId };
  }

  function wait(): TrackSpec {
    return { trackType: TrackType.Wait, trackId: '' };
  }

  function build(id: string, tracks: TrackSpec[], needsRepair = false): Playlist {
    return {
      id,
      playlistName: id,
      description: '',
      playlistType: PlaylistType.Shuffle,
      settings: { repeat: false, repeatCount: 0, randomDelay: false, delayMin: 0, delayMax: 0 },
      tracks: tracks.map((t, idx) => ({
        ...t,
        id: uuid(),
        playlistId: id,
        idx,
        durationDS: 10,
        randomWait: false,
        durationMaxDS: 10,
        trackName: t.trackId,
      })),
      needsRepair,
    };
  }

  async function save(id: string, tracks: TrackSpec[]): Promise<void> {
    await playlists.upsertPlaylist(build(id, tracks));
  }

  async function listed(): Promise<Record<string, boolean>> {
    const all = await playlists.getAllPlaylists();
    return Object.fromEntries(all.map((p) => [p.id, p.needsRepair]));
  }

  // Save refuses a cycle, so one already stored is made by hand.
  function addTrackRow(playlistId: string, track: TrackSpec, idx: number): void {
    raw
      .prepare(
        `INSERT INTO playlist_tracks
           (id, playlist_id, idx, duration_ds, random_wait, duration_max_ds, track_type, track_id, track_name)
         VALUES (?, ?, ?, 10, 0, 10, ?, ?, ?)`,
      )
      .run(uuid(), playlistId, idx, track.trackType, track.trackId, track.trackId);
  }

  it('getAllPlaylists flags a playlist that plays a script needing repair, directly or nested', async () => {
    expect(await listed()).toEqual(EXPECTED);
  });

  it.each(Object.entries(EXPECTED))('getPlaylist(%s) has needsRepair %s', async (id, expected) => {
    expect((await playlists.getPlaylist(id))?.needsRepair).toBe(expected);
  });

  it('clears every flag once the script is repaired', async () => {
    raw.prepare("UPDATE gpio_channels SET enabled = 1 WHERE id = 'gpio-broken'").run();

    expect(Object.values(await listed()).every((flag) => flag === false)).toBe(true);
    expect((await playlists.getPlaylist('p-deep'))?.needsRepair).toBe(false);
  });

  it("ignores a save request's needsRepair", async () => {
    await playlists.upsertPlaylist(build('p-ok', [script('s-ok')], true));

    expect((await listed())['p-ok']).toBe(false);
    expect((await playlists.getPlaylist('p-ok'))?.needsRepair).toBe(false);
  });

  it('a copy keeps the flag', async () => {
    const copy = await playlists.copyPlaylist('p-nested');

    expect(copy?.needsRepair).toBe(true);
  });

  // Only the loads that return the flag work it out (getStoredPlaylist's
  // JSDoc says why); playback's side is api_server.run_playlist.test.ts.
  describe('who works the flag out', () => {
    function askSpy() {
      return vi.spyOn(ImportedScriptRepository.prototype, 'getScriptIdsNeedingRepair');
    }

    it('getPlaylist asks once, however deep the nesting', async () => {
      const ask = askSpy();

      expect((await playlists.getPlaylist('p-deep'))?.needsRepair).toBe(true);

      expect(ask).toHaveBeenCalledTimes(1);
      expect(new Set(ask.mock.calls[0]?.[0])).toEqual(new Set(['s-ok', 's-broken']));
    });

    // p-direct reaches s-broken only, though the graph holds s-ok too.
    it('getPlaylist asks only about the scripts its playlist reaches', async () => {
      const ask = askSpy();

      await playlists.getPlaylist('p-direct');

      expect(ask.mock.calls).toEqual([[['s-broken']]]);
    });

    it('getAllPlaylists asks once for every playlist', async () => {
      const ask = askSpy();

      await playlists.getAllPlaylists();

      expect(ask).toHaveBeenCalledTimes(1);
    });

    it('getStoredPlaylist returns the playlist and its tracks, with no flag and no channel read', async () => {
      const ask = askSpy();

      const stored = await playlists.getStoredPlaylist('p-nested');

      expect(ask).not.toHaveBeenCalled();
      expect(stored).not.toHaveProperty('needsRepair');
      expect(stored?.tracks.map((t) => [t.trackType, t.trackId])).toEqual([
        [TrackType.Script, 's-ok'],
        [TrackType.Playlist, 'p-direct'],
      ]);
    });

    it('getStoredPlaylist returns null for a deleted playlist', async () => {
      expect(await playlists.getStoredPlaylist('p-gone')).toBeNull();
    });

    it('the cycle check on save reads no channel, though it walks the nested playlists', async () => {
      const ask = askSpy();

      await save('p-deeper', [playlist('p-deep')]);

      expect(ask).not.toHaveBeenCalled();
    });
  });

  describe('a cycle already stored', () => {
    beforeEach(async () => {
      await save('p-cycle-a', [script('s-ok')]);
      await save('p-cycle-b', [playlist('p-cycle-a')]);
      addTrackRow('p-cycle-a', playlist('p-cycle-b'), 1);
    });

    it('still ends, with no flag when no script in it needs repair', async () => {
      expect((await listed())['p-cycle-a']).toBe(false);
      expect((await playlists.getPlaylist('p-cycle-b'))?.needsRepair).toBe(false);
    });

    it('flags every playlist in it when one script in it needs repair', async () => {
      addTrackRow('p-cycle-b', script('s-broken'), 1);

      const flags = await listed();
      expect([flags['p-cycle-a'], flags['p-cycle-b']]).toEqual([true, true]);
      expect((await playlists.getPlaylist('p-cycle-a'))?.needsRepair).toBe(true);
    });
  });
});
