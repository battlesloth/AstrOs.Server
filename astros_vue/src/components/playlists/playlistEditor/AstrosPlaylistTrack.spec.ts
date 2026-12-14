import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { nextTick, reactive } from 'vue';
import { mount, enableAutoUnmount } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import { createPinia, setActivePinia } from 'pinia';
import AstrosPlaylistTrack from './AstrosPlaylistTrack.vue';
import AstrosSearchSelect from '@/components/common/searchableSelect/AstrosSearchSelect.vue';
import { usePlaylistsStore } from '@/stores/playlists';
import { PlaylistType } from '@/enums/playlists/playlistType';
import { TrackType } from '@/enums/playlists/trackType';
import type { PlaylistTrack } from '@/models/playlists/playlistTrack';
import enUS from '@/locales/enUS.json';

enableAutoUnmount(afterEach);

const i18n = createI18n({
  legacy: false,
  locale: 'en-US',
  messages: { 'en-US': enUS },
});

function track(trackType: TrackType, trackId: string): PlaylistTrack {
  return {
    id: 't-1',
    playlistId: 'p-1',
    idx: 0,
    durationDS: 0,
    randomWait: false,
    durationMaxDS: 0,
    trackType,
    trackId,
    trackName: '',
  };
}

function mountTrack(value: PlaylistTrack) {
  return mount(AstrosPlaylistTrack, {
    props: { playlistType: PlaylistType.Shuffle, track: value },
    global: { plugins: [i18n], stubs: { 'v-icon': true } },
  });
}

const BADGE = '[data-testid="playlist-track-repair-badge"]';

// T-038: the editor marks a Script track whose script needs repair, from its
// track picker's list (GET /api/scripts/all-names).
describe('AstrosPlaylistTrack: needs repair', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    usePlaylistsStore().scripts = [
      { id: 's-broken', scriptName: 'Broken', description: '', needsRepair: true },
      { id: 's-ok', scriptName: 'Fine', description: '', needsRepair: false },
    ];
  });

  it("marks a Script track whose script needs repair with the script badge's text", () => {
    const badge = mountTrack(track(TrackType.Script, 's-broken')).get(BADGE);

    expect(badge.text()).toBe('Needs repair');
    expect(badge.attributes('title')).toBe('Open the script to fix its channels');
  });

  it('marks no Script track whose script needs no repair', () => {
    expect(mountTrack(track(TrackType.Script, 's-ok')).find(BADGE).exists()).toBe(false);
  });

  it('marks no Script track with no script chosen yet', () => {
    expect(mountTrack(track(TrackType.Script, '')).find(BADGE).exists()).toBe(false);
  });

  // The Playlists page's badge covers a nested playlist; a track id names a
  // script only on a Script track.
  it('marks no Playlist track, whatever its id', () => {
    expect(mountTrack(track(TrackType.Playlist, 's-broken')).find(BADGE).exists()).toBe(false);
  });

  it('follows the track when the editor swaps it for another', async () => {
    const wrapper = mountTrack(track(TrackType.Script, 's-ok'));

    await wrapper.setProps({ track: track(TrackType.Script, 's-broken') });

    expect(wrapper.find(BADGE).exists()).toBe(true);
  });

  // The editor's picker writes trackId into the reactive track in place.
  it('follows the picker when its script is changed', async () => {
    const value = reactive(track(TrackType.Script, 's-ok'));
    const wrapper = mountTrack(value);

    wrapper.getComponent(AstrosSearchSelect).vm.$emit('update:modelValue', 's-broken');
    await nextTick();

    expect(value.trackId).toBe('s-broken');
    expect(wrapper.find(BADGE).exists()).toBe(true);
  });

  // The mark reads the store's list as it is now, not a copy taken at mount
  // (loadData replaces the list on each call).
  it("follows the store's script list", async () => {
    const store = usePlaylistsStore();
    const scripts = store.scripts;
    store.scripts = [];
    const wrapper = mountTrack(track(TrackType.Script, 's-broken'));
    expect(wrapper.find(BADGE).exists()).toBe(false);

    store.scripts = scripts;
    await nextTick();

    expect(wrapper.find(BADGE).exists()).toBe(true);
  });
});
