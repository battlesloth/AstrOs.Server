import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import AstrosFirmwareVersionDelta from '../AstrosFirmwareVersionDelta.vue';

const i18n = createI18n({
  legacy: false,
  locale: 'en-US',
  messages: {
    'en-US': {
      firmware_view: {
        controllers: {
          up_to_date_suffix: '· up to date',
          downgrade_pill: 'DOWNGRADE',
        },
      },
    },
  },
});

function render(current: string, target: string | null) {
  return mount(AstrosFirmwareVersionDelta, {
    props: { current, target },
    global: { plugins: [i18n] },
  });
}

describe('AstrosFirmwareVersionDelta', () => {
  it('renders the current version alone when target is null (no suffix, no arrow)', () => {
    // With no release picked there is nothing to be up to date with: a board
    // on 1.2.2, below the minimum, must not read "up to date".
    const w = render('1.2.2', null);
    expect(w.text()).toBe('1.2.2');
    expect(w.find('.astros-firmware-version-delta__suffix').exists()).toBe(false);
    expect(w.find('.astros-firmware-version-delta__arrow').exists()).toBe(false);
  });

  it('renders the unknown placeholder alone when current is — and target is null', () => {
    const w = render('—', null);
    expect(w.text()).toBe('—');
    expect(w.text()).not.toContain('up to date');
    expect(w.text()).not.toContain('→');
  });

  it('renders the up-to-date suffix when current equals target', () => {
    const w = render('v1.4.2', 'v1.4.2');
    expect(w.text()).toContain('up to date');
    expect(w.text()).not.toContain('→');
  });

  it('renders the up-to-date suffix when the board reports the target without its v prefix', () => {
    const w = render('1.3.0-RC.1', 'v1.3.0-RC.1');
    expect(w.find('.astros-firmware-version-delta__current').text()).toBe('1.3.0-RC.1');
    expect(w.find('.astros-firmware-version-delta__suffix').exists()).toBe(true);
    expect(w.text()).toContain('up to date');
    expect(w.find('.astros-firmware-version-delta__arrow').exists()).toBe(false);
    expect(w.find('.astros-firmware-version-delta__target').exists()).toBe(false);
  });

  it('renders — → target for an unknown board with a target', () => {
    const w = render('—', 'v1.3.0');
    expect(w.text()).toContain('—');
    expect(w.text()).toContain('→');
    expect(w.find('.astros-firmware-version-delta__target').text()).toBe('v1.3.0');
    expect(w.text()).not.toContain('up to date');
    expect(w.text()).not.toContain('DOWNGRADE');
    expect(w.classes()).not.toContain('is-downgrade');
  });

  it('renders current → local-build for the upload target, never up to date or a downgrade', () => {
    const w = render('1.3.0-RC.1', 'local-build');
    expect(w.find('.astros-firmware-version-delta__current').text()).toBe('1.3.0-RC.1');
    expect(w.text()).toContain('→');
    expect(w.find('.astros-firmware-version-delta__target').text()).toBe('local-build');
    expect(w.text()).not.toContain('up to date');
    expect(w.text()).not.toContain('DOWNGRADE');
    expect(w.classes()).not.toContain('is-downgrade');
  });

  it('renders a from → to arrow on upgrade with no downgrade pill', () => {
    const w = render('v1.3.0', 'v1.4.2');
    expect(w.text()).toContain('v1.3.0');
    expect(w.text()).toContain('v1.4.2');
    expect(w.text()).toContain('→');
    expect(w.text()).not.toContain('DOWNGRADE');
    expect(w.classes()).not.toContain('is-downgrade');
  });

  it('renders the downgrade pill and is-downgrade class on downgrade', () => {
    const w = render('v1.4.2', 'v1.3.0');
    expect(w.text()).toContain('DOWNGRADE');
    expect(w.classes()).toContain('is-downgrade');
  });

  it('renders neither downgrade pill nor up-to-date suffix when current is malformed', () => {
    // NaN guard: compareTags returns NaN; we must NOT silently classify as
    // upgrade or downgrade. The component shows the bare from → to.
    const w = render('not-a-version', 'v1.4.2');
    expect(w.text()).toContain('not-a-version');
    expect(w.text()).toContain('v1.4.2');
    expect(w.text()).toContain('→');
    expect(w.text()).not.toContain('DOWNGRADE');
    expect(w.classes()).not.toContain('is-downgrade');
  });
});
