import type { PlaylistTrack } from './playlistTrack.js';
import { PlaylistType } from './playlistType.js';

export interface PlaylistSettings {
  repeat: boolean;
  repeatCount: number;
  randomDelay: boolean;
  delayMin: number;
  delayMax: number;
}

export interface Playlist {
  id: string;
  playlistName: string;
  description: string;
  playlistType: PlaylistType;
  tracks: PlaylistTrack[];
  settings: PlaylistSettings;
  // Worked out by getAllPlaylists and getPlaylist (T-038; getStoredPlaylist
  // leaves it out, see StoredPlaylist): true when a Script track, directly or
  // through a nested Playlist track, holds a script whose needsRepair is true.
  // A save ignores the request's.
  needsRepair: boolean;
}

// A playlist as stored, without needsRepair: what the cycle check and
// playback load (PlaylistRepository.getStoredPlaylist), since working the
// flag out reads every channel of every script the playlist reaches.
export type StoredPlaylist = Omit<Playlist, 'needsRepair'>;
