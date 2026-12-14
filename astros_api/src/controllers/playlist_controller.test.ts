import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Kysely } from 'kysely';
import { Database } from '../dal/types.js';
import { createKyselyConnection, migrateToLatest } from '../dal/database.js';
import { copyPlaylist, getPlaylist, savePlaylist } from './playlist_controller.js';
import { PlaylistRepository } from '../dal/repositories/playlist_repository.js';
import { PlaylistType } from '../models/playlists/playlistType.js';
import { TrackType } from '../models/playlists/trackType.js';
import { v4 as uuid } from 'uuid';
// The specifiers playlist_controller.ts and playlist_repository.ts import
// them through, so the spies are on the instances they call (CLAUDE.md
// Vitest gotchas).
import { logger } from 'src/logger.js';
import { ScriptRepository } from 'src/dal/repositories/script_repository.js';

function mockRes() {
  const res: any = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  return res;
}

describe('Playlist Controller', () => {
  let db: Kysely<Database>;

  beforeEach(async () => {
    db = createKyselyConnection().db;
    await migrateToLatest(db);
  });

  afterEach(async () => {
    await db.destroy();
  });

  describe('getPlaylist', () => {
    it('should return 200 with playlist data when found', async () => {
      const repo = new PlaylistRepository(db);
      const playlistId = uuid();

      await repo.upsertPlaylist({
        id: playlistId,
        playlistName: 'Test Playlist',
        description: 'A test',
        playlistType: PlaylistType.Sequential,
        tracks: [],
        settings: {
          repeat: false,
          repeatCount: 0,
          randomDelay: false,
          delayMin: 0,
          delayMax: 0,
        },
      });

      const req: any = { query: { id: playlistId } };
      const res = mockRes();

      await getPlaylist(db, req, res, vi.fn());

      expect(res.status).toHaveBeenCalledWith(200);
      const response = res.json.mock.calls[0][0];
      expect(response.playlistName).toBe('Test Playlist');
    });

    it('should return 404 when playlist not found', async () => {
      const req: any = { query: { id: 'nonexistent' } };
      const res = mockRes();

      await getPlaylist(db, req, res, vi.fn());

      expect(res.status).toHaveBeenCalledWith(404);
    });
  });

  // Since T-038 both loads work out needsRepair, which reads channels and
  // can fail. Copy's id is in the body, so no access-log line names its
  // playlist; the editor's GET has it in the URL, but the error line should
  // say which load failed on its own.
  describe('a load whose needsRepair fails', () => {
    const failure = new Error('SQLITE_IOERR: disk I/O error');
    let errorSpy: ReturnType<typeof vi.spyOn>;
    let playlistId: string;

    beforeEach(async () => {
      playlistId = uuid();
      await new PlaylistRepository(db).upsertPlaylist({
        id: playlistId,
        playlistName: 'Test Playlist',
        description: '',
        playlistType: PlaylistType.Sequential,
        tracks: [],
        settings: { repeat: false, repeatCount: 0, randomDelay: false, delayMin: 0, delayMax: 0 },
      });
      vi.spyOn(ScriptRepository.prototype, 'getScriptIdsNeedingRepair').mockRejectedValue(failure);
      errorSpy = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('getPlaylist answers 500 and logs the id', async () => {
      const res = mockRes();

      await getPlaylist(db, { query: { id: playlistId } }, res, vi.fn());

      expect(res.status.mock.calls).toEqual([[500]]);
      expect(errorSpy).toHaveBeenCalledWith(
        { err: failure, playlistId },
        'getPlaylist: load failed',
      );
    });

    it('copyPlaylist answers 500, logs the id, and copies nothing', async () => {
      const res = mockRes();

      await copyPlaylist(db, { body: { id: playlistId } }, res, vi.fn());

      expect(res.status.mock.calls).toEqual([[500]]);
      expect(errorSpy).toHaveBeenCalledWith(
        { err: failure, playlistId },
        'copyPlaylist: copy failed',
      );
      expect((await db.selectFrom('playlists').select('id').execute()).map((r) => r.id)).toEqual([
        playlistId,
      ]);
    });
  });

  describe('savePlaylist', () => {
    it('should return 400 with structured error when saving a cyclic playlist', async () => {
      const playlistId = uuid();
      const offendingTrackId = uuid();

      const cyclicPlaylist = {
        id: playlistId,
        playlistName: 'Self Loop',
        description: '',
        playlistType: PlaylistType.Sequential,
        tracks: [
          {
            id: offendingTrackId,
            playlistId,
            idx: 0,
            durationDS: 0,
            durationMaxDS: 0,
            randomWait: false,
            trackType: TrackType.Playlist,
            trackId: playlistId, // points to itself
            trackName: 'Recursive Entry',
          },
        ],
        settings: {
          repeat: false,
          repeatCount: 0,
          randomDelay: false,
          delayMin: 0,
          delayMax: 0,
        },
      };

      const req: any = { body: cyclicPlaylist };
      const res = mockRes();

      await savePlaylist(db, req, res, vi.fn());

      expect(res.status).toHaveBeenCalledWith(400);
      const response = res.json.mock.calls[0][0];
      expect(response.error).toBe('playlist_cycle');
      expect(response.message).toContain('Recursive Entry');
      expect(response.offendingTrack).toMatchObject({
        id: offendingTrackId,
        trackName: 'Recursive Entry',
        idx: 0,
        trackId: playlistId,
      });
    });

    it('should return 200 with success when saving a valid playlist', async () => {
      const playlistId = uuid();

      const validPlaylist = {
        id: playlistId,
        playlistName: 'Valid',
        description: '',
        playlistType: PlaylistType.Sequential,
        tracks: [],
        settings: {
          repeat: false,
          repeatCount: 0,
          randomDelay: false,
          delayMin: 0,
          delayMax: 0,
        },
      };

      const req: any = { body: validPlaylist };
      const res = mockRes();

      await savePlaylist(db, req, res, vi.fn());

      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: 'success' });
    });
  });
});
