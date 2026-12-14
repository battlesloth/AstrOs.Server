import type { PlaylistType } from '@/enums/playlists/playlistType';
import type { PlaylistTrack } from './playlistTrack';
import type { PlaylistSettings } from './playlistSettings';

export interface Playlist {
  id: string;
  playlistName: string;
  description: string;
  playlistType: PlaylistType;
  tracks: PlaylistTrack[];
  settings: PlaylistSettings;
  // Set by the API on every load (T-038): a Script track, directly or through
  // a nested Playlist track, holds a script that needs repair. A save ignores it.
  needsRepair: boolean;
}
