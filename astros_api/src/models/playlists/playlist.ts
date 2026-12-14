import type { PlaylistTrack } from './playlistTrack.js';
import { PlaylistType } from './playlistType.js';

export interface PlaylistSettings {
  repeat: boolean;
  repeatCount: number;
  randomDelay: boolean;
  delayMin: number;
  delayMax: number;
}

// A playlist as stored: what a save takes, and what the cycle check and
// playback load (PlaylistRepository.getStoredPlaylist; its JSDoc says why).
export interface StoredPlaylist {
  id: string;
  playlistName: string;
  description: string;
  playlistType: PlaylistType;
  tracks: PlaylistTrack[];
  settings: PlaylistSettings;
}

export interface Playlist extends StoredPlaylist {
  // Worked out by getAllPlaylists and getPlaylist (T-038): true when a Script
  // track, directly or through a nested Playlist track, holds a script whose
  // needsRepair is true. A save takes a StoredPlaylist, so it never reads it.
  needsRepair: boolean;
}
