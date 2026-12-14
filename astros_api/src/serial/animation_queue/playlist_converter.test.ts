import { describe, expect, it, vi } from 'vitest';
import { convertPlaylistToQueueItem } from './playlist_converter.js';
import { PlaylistSettings, StoredPlaylist } from '../../models/playlists/playlist.js';
import { PlaylistTrack } from '../../models/playlists/playlistTrack.js';
import { PlaylistType } from '../../models/playlists/playlistType.js';
import { TrackType } from '../../models/playlists/trackType.js';
import { PlaylistRepository } from '../../dal/repositories/playlist_repository.js';
import { PlaylistCycleError } from 'src/models/playlists/playlist_cycle_error.js';
import { logger } from 'src/logger.js';

function makeSettings(overrides: Partial<PlaylistSettings> = {}): PlaylistSettings {
  return {
    repeat: false,
    repeatCount: 0,
    randomDelay: false,
    delayMin: 0,
    delayMax: 0,
    ...overrides,
  };
}

function makeTrack(overrides: Partial<PlaylistTrack>): PlaylistTrack {
  return {
    id: 'track-id',
    playlistId: 'playlist-id',
    idx: 0,
    durationDS: 10,
    randomWait: false,
    durationMaxDS: 0,
    trackType: TrackType.Script,
    trackId: 'script-1',
    trackName: 'Script 1',
    ...overrides,
  };
}

// Script-duration lookup the converter now consumes (scriptId → durationDS).
function durations(entries: Array<[string, number]> = []): Map<string, number> {
  return new Map(entries);
}

function makeMockRepo(
  playlists: Map<string, StoredPlaylist> = new Map(),
  callLimit = 1000,
): Pick<PlaylistRepository, 'getStoredPlaylist'> {
  let callCount = 0;
  return {
    getStoredPlaylist: vi.fn(async (id: string) => {
      callCount += 1;
      if (callCount > callLimit) {
        // Test safety net: prevents infinite recursion from hanging vitest
        // if the production code fails to detect a cycle.
        throw new Error(
          `Test safety: getStoredPlaylist called more than ${callLimit} times (likely infinite recursion in playlist converter)`,
        );
      }
      return playlists.get(id) ?? null;
    }),
  };
}

describe('Playlist Converter', () => {
  it('should source script-track duration from the referenced script, ignoring the track durationDS', async () => {
    const playlist: StoredPlaylist = {
      id: 'p1',
      playlistName: 'Test',
      description: '',
      playlistType: PlaylistType.Sequential,
      tracks: [
        // durationDS is a decoy: playlist Script tracks store 0 (or stale)
        // values, so the converter must use the script's recorded duration.
        makeTrack({ idx: 0, durationDS: 999, trackId: 'script-1' }),
        makeTrack({ idx: 1, durationDS: 999, trackId: 'script-2' }),
      ],
      settings: makeSettings(),
    };

    const result = await convertPlaylistToQueueItem(
      playlist,
      makeMockRepo(),
      durations([
        ['script-1', 50],
        ['script-2', 30],
      ]),
      [],
    );

    expect(result.tracks).toHaveLength(2);
    expect(result.tracks[0]).toEqual({ id: 'script-1', duration: 5000, isWait: false });
    expect(result.tracks[1]).toEqual({ id: 'script-2', duration: 3000, isWait: false });
  });

  it('should default script-track duration to 0 when the script is unknown', async () => {
    const playlist: StoredPlaylist = {
      id: 'p1',
      playlistName: 'Test',
      description: '',
      playlistType: PlaylistType.Sequential,
      tracks: [makeTrack({ idx: 0, durationDS: 999, trackId: 'ghost-script' })],
      settings: makeSettings(),
    };

    const result = await convertPlaylistToQueueItem(playlist, makeMockRepo(), durations(), []);

    expect(result.tracks[0]).toEqual({ id: 'ghost-script', duration: 0, isWait: false });
  });

  it('should warn once per conversion, naming the run playlist and each unknown script', async () => {
    const warnSpy = vi.spyOn(logger, 'warn');
    try {
      // 'ghost-script' appears twice (top level and nested — deduped),
      // 'ghost-nested' only inside the nested playlist (so the nested path must
      // collect too), and a known script has a recorded length of 0 (not unknown).
      const nested: StoredPlaylist = {
        id: 'nested-1',
        playlistName: 'Nested',
        description: '',
        playlistType: PlaylistType.Sequential,
        tracks: [
          makeTrack({
            playlistId: 'nested-1',
            idx: 0,
            trackId: 'ghost-script',
            trackName: 'Ghost',
          }),
          makeTrack({ playlistId: 'nested-1', idx: 1, trackId: 'ghost-nested', trackName: 'Deep' }),
        ],
        settings: makeSettings(),
      };
      const playlist: StoredPlaylist = {
        id: 'p1',
        playlistName: 'Test',
        description: '',
        playlistType: PlaylistType.SequentialRepeatable,
        tracks: [
          makeTrack({ playlistId: 'p1', idx: 0, trackId: 'ghost-script', trackName: 'Ghost' }),
          makeTrack({ playlistId: 'p1', idx: 1, trackId: 'zero-length' }),
          makeTrack({
            playlistId: 'p1',
            idx: 2,
            trackType: TrackType.Playlist,
            trackId: 'nested-1',
            trackName: 'Nested',
          }),
        ],
        settings: makeSettings(),
      };

      await convertPlaylistToQueueItem(
        playlist,
        makeMockRepo(new Map([['nested-1', nested]])),
        durations([['zero-length', 0]]),
        [],
      );

      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(warnSpy).toHaveBeenCalledWith(
        {
          playlistId: 'p1',
          unknownScripts: [
            { id: 'ghost-script', trackName: 'Ghost' },
            { id: 'ghost-nested', trackName: 'Deep' },
          ],
        },
        'Playlist references unknown scripts; timing them as 0 ms',
      );
    } finally {
      warnSpy.mockRestore();
    }
  });

  describe('delay settings', () => {
    function delayPlaylist(
      playlistType: PlaylistType,
      settings: Partial<PlaylistSettings>,
    ): StoredPlaylist {
      return {
        id: 'p1',
        playlistName: 'Test',
        description: '',
        playlistType,
        tracks: [makeTrack({ idx: 0 })],
        settings: makeSettings(settings),
      };
    }

    it.each([
      // [label, settings, expected min, expected max]
      ['missing delays', { delayMin: undefined, delayMax: undefined }, 0, 0],
      ['a negative delay', { delayMin: -10, delayMax: -10 }, 0, 0],
      [
        'a delay beyond the timer maximum',
        { delayMin: 30_000_000, delayMax: 30_000_000 },
        2 ** 31 - 1,
        2 ** 31 - 1,
      ],
      ['an infinite delay', { delayMin: Infinity, delayMax: Infinity }, 2 ** 31 - 1, 2 ** 31 - 1],
      [
        'only an invalid random maximum',
        { randomDelay: true, delayMin: 10, delayMax: 30_000_000 },
        1000,
        2 ** 31 - 1,
      ],
    ])('normalizes %s for a delay type and warns once', async (_label, settings, min, max) => {
      const warnSpy = vi.spyOn(logger, 'warn');
      try {
        const result = await convertPlaylistToQueueItem(
          delayPlaylist(
            PlaylistType.ShuffleWithDelayAndRepeat,
            settings as Partial<PlaylistSettings>,
          ),
          makeMockRepo(),
          durations([['script-1', 10]]),
          [],
        );

        expect(result.shuffleWaitMin).toBe(min);
        expect(result.shuffleWaitMax).toBe(max);
        expect(warnSpy).toHaveBeenCalledTimes(1);
        expect(warnSpy).toHaveBeenCalledWith(
          expect.objectContaining({ playlistId: 'p1' }),
          'Invalid playlist delay settings; using a safe value',
        );
      } finally {
        warnSpy.mockRestore();
      }
    });

    it('does not warn about unused delay settings on a non-delay type', async () => {
      const warnSpy = vi.spyOn(logger, 'warn');
      try {
        await convertPlaylistToQueueItem(
          delayPlaylist(PlaylistType.SequentialRepeatable, {
            delayMin: undefined,
            delayMax: undefined,
          } as Partial<PlaylistSettings>),
          makeMockRepo(),
          durations([['script-1', 10]]),
          [],
        );

        expect(warnSpy).not.toHaveBeenCalled();
      } finally {
        warnSpy.mockRestore();
      }
    });
  });

  it('should convert wait tracks with isWait=true using the track durationDS', async () => {
    const playlist: StoredPlaylist = {
      id: 'p1',
      playlistName: 'Test',
      description: '',
      playlistType: PlaylistType.Sequential,
      tracks: [makeTrack({ idx: 0, trackType: TrackType.Wait, trackId: 'wait-1', durationDS: 20 })],
      settings: makeSettings(),
    };

    const result = await convertPlaylistToQueueItem(playlist, makeMockRepo(), durations(), []);

    expect(result.tracks).toHaveLength(1);
    expect(result.tracks[0]).toEqual({ id: 'wait-1', duration: 2000, isWait: true });
  });

  it('should randomize wait duration when randomWait is true', async () => {
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValueOnce(0.5);

    const playlist: StoredPlaylist = {
      id: 'p1',
      playlistName: 'Test',
      description: '',
      playlistType: PlaylistType.Sequential,
      tracks: [
        makeTrack({
          idx: 0,
          trackType: TrackType.Wait,
          trackId: 'wait-1',
          durationDS: 10,
          randomWait: true,
          durationMaxDS: 50,
        }),
      ],
      settings: makeSettings(),
    };

    const result = await convertPlaylistToQueueItem(playlist, makeMockRepo(), durations(), []);

    // min=1000ms, max=5000ms, random=0.5 → 1000 + floor(0.5 * 4001) = 1000 + 2000 = 3000
    expect(result.tracks[0]).toEqual({ id: 'wait-1', duration: 3000, isWait: true });

    randomSpy.mockRestore();
  });

  it('should resolve nested playlist tracks into QueueTrack[] using script durations', async () => {
    const nestedPlaylist: StoredPlaylist = {
      id: 'nested-p',
      playlistName: 'Nested',
      description: '',
      playlistType: PlaylistType.Sequential,
      tracks: [
        makeTrack({ idx: 0, trackId: 'sub-script-1', durationDS: 999 }),
        makeTrack({ idx: 1, trackId: 'sub-script-2', durationDS: 999 }),
      ],
      settings: makeSettings(),
    };

    const repo = makeMockRepo(new Map([['nested-p', nestedPlaylist]]));

    const playlist: StoredPlaylist = {
      id: 'p1',
      playlistName: 'Test',
      description: '',
      playlistType: PlaylistType.Sequential,
      tracks: [
        makeTrack({ idx: 0, trackId: 'script-1', durationDS: 999 }),
        makeTrack({ idx: 1, trackType: TrackType.Playlist, trackId: 'nested-p', durationDS: 0 }),
      ],
      settings: makeSettings(),
    };

    const result = await convertPlaylistToQueueItem(
      playlist,
      repo,
      durations([
        ['script-1', 10],
        ['sub-script-1', 15],
        ['sub-script-2', 25],
      ]),
      [],
    );

    expect(result.tracks).toHaveLength(2);
    // First track: regular script
    expect(result.tracks[0]).toEqual({ id: 'script-1', duration: 1000, isWait: false });
    // Second track: nested playlist as QueueTrack[]
    expect(Array.isArray(result.tracks[1])).toBe(true);
    const subTracks = result.tracks[1] as Array<{ id: string; duration: number; isWait: boolean }>;
    expect(subTracks).toHaveLength(2);
    expect(subTracks[0]).toEqual({ id: 'sub-script-1', duration: 1500, isWait: false });
    expect(subTracks[1]).toEqual({ id: 'sub-script-2', duration: 2500, isWait: false });
  });

  it('should flatten deeply nested playlists into a single QueueTrack[]', async () => {
    // Structure: top [a, [b, c, [e, f], g], h]
    // Expected:  top [a, [b, c, e, f, g], h]

    const deepPlaylist: StoredPlaylist = {
      id: 'deep-p',
      playlistName: 'Deep',
      description: '',
      playlistType: PlaylistType.Sequential,
      tracks: [
        makeTrack({ idx: 0, trackId: 'e', durationDS: 999 }),
        makeTrack({ idx: 1, trackId: 'f', durationDS: 999 }),
      ],
      settings: makeSettings(),
    };

    const midPlaylist: StoredPlaylist = {
      id: 'mid-p',
      playlistName: 'Mid',
      description: '',
      playlistType: PlaylistType.Sequential,
      tracks: [
        makeTrack({ idx: 0, trackId: 'b', durationDS: 999 }),
        makeTrack({ idx: 1, trackId: 'c', durationDS: 999 }),
        makeTrack({ idx: 2, trackType: TrackType.Playlist, trackId: 'deep-p', durationDS: 0 }),
        makeTrack({ idx: 3, trackId: 'g', durationDS: 999 }),
      ],
      settings: makeSettings(),
    };

    const repo = makeMockRepo(
      new Map([
        ['mid-p', midPlaylist],
        ['deep-p', deepPlaylist],
      ]),
    );

    const playlist: StoredPlaylist = {
      id: 'top',
      playlistName: 'Top',
      description: '',
      playlistType: PlaylistType.Sequential,
      tracks: [
        makeTrack({ idx: 0, trackId: 'a', durationDS: 999 }),
        makeTrack({ idx: 1, trackType: TrackType.Playlist, trackId: 'mid-p', durationDS: 0 }),
        makeTrack({ idx: 2, trackId: 'h', durationDS: 999 }),
      ],
      settings: makeSettings(),
    };

    const result = await convertPlaylistToQueueItem(
      playlist,
      repo,
      durations([
        ['a', 10],
        ['h', 10],
      ]),
      [],
    );

    expect(result.tracks).toHaveLength(3);
    // track 0: script 'a'
    expect(result.tracks[0]).toEqual({ id: 'a', duration: 1000, isWait: false });
    // track 1: flattened [b, c, e, f, g]
    expect(Array.isArray(result.tracks[1])).toBe(true);
    const flat = result.tracks[1] as Array<{ id: string }>;
    expect(flat.map((t) => t.id)).toEqual(['b', 'c', 'e', 'f', 'g']);
    // track 2: script 'h'
    expect(result.tracks[2]).toEqual({ id: 'h', duration: 1000, isWait: false });
  });

  it('should skip nested playlist track if not found in DB', async () => {
    const repo = makeMockRepo(); // empty — getStoredPlaylist returns null

    const playlist: StoredPlaylist = {
      id: 'p1',
      playlistName: 'Test',
      description: '',
      playlistType: PlaylistType.Sequential,
      tracks: [makeTrack({ idx: 0, trackType: TrackType.Playlist, trackId: 'missing-playlist' })],
      settings: makeSettings(),
    };

    const result = await convertPlaylistToQueueItem(playlist, repo, durations(), []);

    expect(result.tracks).toHaveLength(0);
  });

  it('should map repeat settings: repeat=true, repeatCount=3 → repeatsLeft=3', async () => {
    const playlist: StoredPlaylist = {
      id: 'p1',
      playlistName: 'Test',
      description: '',
      playlistType: PlaylistType.SequentialRepeatable,
      tracks: [makeTrack({ idx: 0 })],
      settings: makeSettings({ repeat: true, repeatCount: 3 }),
    };

    const result = await convertPlaylistToQueueItem(playlist, makeMockRepo(), durations(), []);
    expect(result.repeatsLeft).toBe(3);
  });

  it('should map repeat settings: repeat=true, repeatCount=0 → repeatsLeft=-1 (infinite)', async () => {
    const playlist: StoredPlaylist = {
      id: 'p1',
      playlistName: 'Test',
      description: '',
      playlistType: PlaylistType.SequentialRepeatable,
      tracks: [makeTrack({ idx: 0 })],
      settings: makeSettings({ repeat: true, repeatCount: 0 }),
    };

    const result = await convertPlaylistToQueueItem(playlist, makeMockRepo(), durations(), []);
    expect(result.repeatsLeft).toBe(-1);
  });

  it('should map repeat settings: repeat=false → repeatsLeft=0', async () => {
    const playlist: StoredPlaylist = {
      id: 'p1',
      playlistName: 'Test',
      description: '',
      playlistType: PlaylistType.Sequential,
      tracks: [makeTrack({ idx: 0 })],
      settings: makeSettings({ repeat: false }),
    };

    const result = await convertPlaylistToQueueItem(playlist, makeMockRepo(), durations(), []);
    expect(result.repeatsLeft).toBe(0);
  });

  it('should map delay settings with durationDS to ms', async () => {
    const playlist: StoredPlaylist = {
      id: 'p1',
      playlistName: 'Test',
      description: '',
      playlistType: PlaylistType.ShuffleWithDelay,
      tracks: [makeTrack({ idx: 0 })],
      settings: makeSettings({ randomDelay: true, delayMin: 10, delayMax: 50 }),
    };

    const warnSpy = vi.spyOn(logger, 'warn');
    try {
      const result = await convertPlaylistToQueueItem(
        playlist,
        makeMockRepo(),
        durations([['script-1', 10]]),
        [],
      );
      expect(result.shuffleWaitMin).toBe(1000);
      expect(result.shuffleWaitMax).toBe(5000);
      expect(warnSpy).not.toHaveBeenCalled(); // valid delays: no false positive
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('should map repeat settings: repeatCount=-1 (what the editor saves for Infinite) → repeatsLeft=-1', async () => {
    const playlist: StoredPlaylist = {
      id: 'p1',
      playlistName: 'Test',
      description: '',
      playlistType: PlaylistType.SequentialRepeatable,
      tracks: [makeTrack({ idx: 0 })],
      settings: makeSettings({ repeat: true, repeatCount: -1 }),
    };

    const result = await convertPlaylistToQueueItem(playlist, makeMockRepo(), durations(), []);
    expect(result.repeatsLeft).toBe(-1);
  });

  it('should use a fixed delay of delayMin when randomDelay is false, ignoring a stale delayMax', async () => {
    // Nothing lowers delayMax once Random Delay is off (its input is hidden and
    // raising delayMin only ever raises it), so it can be stale.
    const playlist: StoredPlaylist = {
      id: 'p1',
      playlistName: 'Test',
      description: '',
      playlistType: PlaylistType.ShuffleWithDelay,
      tracks: [makeTrack({ idx: 0 })],
      settings: makeSettings({ randomDelay: false, delayMin: 10, delayMax: 50 }),
    };

    const warnSpy = vi.spyOn(logger, 'warn');
    try {
      const result = await convertPlaylistToQueueItem(
        playlist,
        makeMockRepo(),
        durations([['script-1', 10]]),
        [],
      );
      expect(result.shuffleWaitMin).toBe(1000);
      expect(result.shuffleWaitMax).toBe(1000);
      // A stale (unused) delayMax is not an invalid setting: no warning.
      expect(warnSpy).not.toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('should preserve playlistType from source', async () => {
    const playlist: StoredPlaylist = {
      id: 'p1',
      playlistName: 'Test',
      description: '',
      playlistType: PlaylistType.ShuffleWithDelayAndRepeat,
      tracks: [],
      settings: makeSettings(),
    };

    const result = await convertPlaylistToQueueItem(playlist, makeMockRepo(), durations(), []);
    expect(result.playlistType).toBe(PlaylistType.ShuffleWithDelayAndRepeat);
  });

  it('should initialize tracksRemaining as empty', async () => {
    const playlist: StoredPlaylist = {
      id: 'p1',
      playlistName: 'Test',
      description: '',
      playlistType: PlaylistType.Sequential,
      tracks: [makeTrack({ idx: 0 })],
      settings: makeSettings(),
    };

    const result = await convertPlaylistToQueueItem(playlist, makeMockRepo(), durations(), []);
    expect(result.tracksRemaining).toEqual([]);
  });

  describe('cycle detection', () => {
    it('should throw PlaylistCycleError on direct self-reference', async () => {
      const selfReferencing: StoredPlaylist = {
        id: 'p1',
        playlistName: 'Self Loop',
        description: '',
        playlistType: PlaylistType.Sequential,
        tracks: [
          makeTrack({
            idx: 0,
            trackType: TrackType.Playlist,
            trackId: 'p1',
            trackName: 'Points To Self',
          }),
        ],
        settings: makeSettings(),
      };

      const repo = makeMockRepo(new Map([['p1', selfReferencing]]));

      await expect(
        convertPlaylistToQueueItem(selfReferencing, repo, durations(), []),
      ).rejects.toThrow(PlaylistCycleError);
    });

    it('should throw PlaylistCycleError on transitive cycle A → B → A', async () => {
      const playlistA: StoredPlaylist = {
        id: 'a',
        playlistName: 'Playlist A',
        description: '',
        playlistType: PlaylistType.Sequential,
        tracks: [
          makeTrack({
            idx: 0,
            trackType: TrackType.Playlist,
            trackId: 'b',
            trackName: 'Points To B',
          }),
        ],
        settings: makeSettings(),
      };
      const playlistB: StoredPlaylist = {
        id: 'b',
        playlistName: 'Playlist B',
        description: '',
        playlistType: PlaylistType.Sequential,
        tracks: [
          makeTrack({
            idx: 0,
            trackType: TrackType.Playlist,
            trackId: 'a',
            trackName: 'Points Back To A',
          }),
        ],
        settings: makeSettings(),
      };

      const repo = makeMockRepo(
        new Map([
          ['a', playlistA],
          ['b', playlistB],
        ]),
      );

      await expect(convertPlaylistToQueueItem(playlistA, repo, durations(), [])).rejects.toThrow(
        PlaylistCycleError,
      );
    });

    it('should allow sibling duplicates of the same sub-playlist (not a cycle)', async () => {
      const sharedSub: StoredPlaylist = {
        id: 'shared',
        playlistName: 'Shared Sub',
        description: '',
        playlistType: PlaylistType.Sequential,
        tracks: [makeTrack({ idx: 0, trackId: 'script-1', durationDS: 10 })],
        settings: makeSettings(),
      };

      const parent: StoredPlaylist = {
        id: 'parent',
        playlistName: 'Parent',
        description: '',
        playlistType: PlaylistType.Sequential,
        tracks: [
          makeTrack({
            idx: 0,
            trackType: TrackType.Playlist,
            trackId: 'shared',
            trackName: 'First Shared',
          }),
          makeTrack({
            idx: 1,
            trackType: TrackType.Playlist,
            trackId: 'shared',
            trackName: 'Second Shared',
          }),
        ],
        settings: makeSettings(),
      };

      const repo = makeMockRepo(new Map([['shared', sharedSub]]));

      const result = await convertPlaylistToQueueItem(parent, repo, durations(), []);

      // Both sibling references to 'shared' should flatten successfully
      expect(result.tracks).toHaveLength(2);
      expect(Array.isArray(result.tracks[0])).toBe(true);
      expect(Array.isArray(result.tracks[1])).toBe(true);
    });
  });
});
