import { describe, it, expect, afterEach } from 'vitest';
import { mount, enableAutoUnmount } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import AstrosPlaylistRow from './AstrosPlaylistRow.vue';
import enUS from '@/locales/enUS.json';

enableAutoUnmount(afterEach);

const i18n = createI18n({
  legacy: false,
  locale: 'en-US',
  messages: { 'en-US': enUS },
});

function mountRow(needsRepair: boolean) {
  return mount(AstrosPlaylistRow, {
    props: {
      playlist: { id: 'p-1', playlistName: 'Parade', description: 'Show loop', needsRepair },
    },
    global: { plugins: [i18n], stubs: { 'v-icon': true } },
  });
}

// T-038: the playlist plays a script that needs repair, directly or nested.
describe('AstrosPlaylistRow: needs repair', () => {
  it('shows a badge saying a script needs repair', () => {
    const badge = mountRow(true).get('[data-testid="playlist-repair-badge"]');

    expect(badge.text()).toBe('A script needs repair');
  });

  it('shows no badge for a playlist that needs no repair', () => {
    expect(mountRow(false).find('[data-testid="playlist-repair-badge"]').exists()).toBe(false);
  });

  it('leaves Play enabled: refusing such a run is a .docs/BACKLOG.md item', async () => {
    const wrapper = mountRow(true);
    const play = wrapper.get('button[aria-label="Play"]');

    expect(play.attributes('disabled')).toBeUndefined();
    await play.trigger('click');
    expect(wrapper.emitted('play')).toEqual([['p-1']]);
  });
});
