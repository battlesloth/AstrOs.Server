import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { ApiServer } from './api_server.js';
import { getDb } from './dal/database.js';
// The specifier api_server.ts imports it through, so a spy sees runPlaylist's
// calls (CLAUDE.md Vitest gotchas).
import { PlaylistRepository } from './dal/repositories/playlist_repository.js';
// Two instances under vitest: playlist_repository.ts calls the src/ one,
// api_server.ts the relative one. The spec watches both.
import { ScriptRepository } from 'src/dal/repositories/script_repository.js';
import { ScriptRepository as ServerScriptRepository } from './dal/repositories/script_repository.js';
import { StoredPlaylist } from './models/playlists/playlist.js';
import { PlaylistTrack } from './models/playlists/playlistTrack.js';
import { PlaylistType } from './models/playlists/playlistType.js';
import { TrackType } from './models/playlists/trackType.js';

function mockRes() {
  const res: { status: Mock; json: Mock } = { status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  return res;
}

type Handler = (req: unknown, res: unknown, next: unknown) => Promise<void>;

// T-038: playback loads with getStoredPlaylist, so neither Play nor a remote
// trigger works out needsRepair (it reads the channels of every script the
// playlist reaches, and fails if a read fails).
describe('ApiServer playlist run', () => {
  let server: ApiServer;
  let addToQueue: Mock;

  beforeEach(async () => {
    server = await ApiServer.bootstrap({
      configOverrides: {
        apiPort: 0,
        websocketPort: 0,
        jwtKey: 'run-playlist-test-key',
        skipSerialSetup: true,
      },
    });
    addToQueue = vi.fn();
    (server as unknown as { animationQueue: { addToQueue: Mock } }).animationQueue.addToQueue =
      addToQueue;

    await new ScriptRepository(getDb()).upsertScript({
      id: 's-run',
      scriptName: 'run test',
      description: '',
      lastSaved: new Date(),
      durationDS: 0,
      playlistCount: 0,
      deploymentStatus: {},
      needsRepair: false,
      scriptChannels: [],
    });
    const playlists = new PlaylistRepository(getDb());
    await playlists.upsertPlaylist(playlist('p-inner', TrackType.Script, 's-run'));
    await playlists.upsertPlaylist(playlist('p-outer', TrackType.Playlist, 'p-inner'));
  });

  afterEach(async () => {
    await server?.shutdown();
    vi.restoreAllMocks();
  });

  function playlist(id: string, trackType: TrackType, trackId: string): StoredPlaylist {
    const track: PlaylistTrack = {
      id: `${id}-track`,
      playlistId: id,
      idx: 0,
      durationDS: 0,
      randomWait: false,
      durationMaxDS: 0,
      trackType,
      trackId,
      trackName: trackId,
    };
    return {
      id,
      playlistName: id,
      description: '',
      playlistType: PlaylistType.Sequential,
      tracks: [track],
      settings: { repeat: false, repeatCount: 0, randomDelay: false, delayMin: 0, delayMax: 0 },
    };
  }

  // runPlaylist is Play's route; remoteControl hands it an id starting 'p'.
  it.each(['runPlaylist', 'remoteControl'])(
    '%s queues a nested playlist without working out needsRepair',
    async (handler) => {
      const flagged = vi.spyOn(PlaylistRepository.prototype, 'getPlaylist');
      const ask = vi.spyOn(ScriptRepository.prototype, 'getScriptIdsNeedingRepair');
      const serverAsk = vi.spyOn(ServerScriptRepository.prototype, 'getScriptIdsNeedingRepair');
      const res = mockRes();

      await (server as unknown as Record<string, Handler>)[handler](
        { query: { id: 'p-outer' } },
        res,
        vi.fn(),
      );

      expect(res.status.mock.calls).toEqual([[200]]);
      expect(addToQueue).toHaveBeenCalledTimes(1);
      expect(flagged).not.toHaveBeenCalled();
      expect(ask).not.toHaveBeenCalled();
      expect(serverAsk).not.toHaveBeenCalled();
      // The spies are the ones a flagged load reaches.
      await new PlaylistRepository(getDb()).getPlaylist('p-outer');
      expect(flagged).toHaveBeenCalledTimes(1);
      expect(ask).toHaveBeenCalledTimes(1);
      await new ServerScriptRepository(getDb()).getScriptIdsNeedingRepair();
      expect(serverAsk).toHaveBeenCalledTimes(1);
    },
  );
});
