import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import AstrosMobileTopBar from './AstrosMobileTopBar.vue';
import type { MobileScreen } from './types';
import enUS from '@/locales/enUS.json';
import { DESKTOP_UA, PHONE_UA, setClientForm } from '@/__tests__/clientForm';

const i18n = createI18n({ legacy: false, locale: 'en-US', messages: { 'en-US': enUS } });

function render(props: { connected: boolean; screen: MobileScreen }) {
  return mount(AstrosMobileTopBar, { props, global: { plugins: [i18n] } });
}

describe('AstrosMobileTopBar', () => {
  it('shows the connection status and green styling when connected on the remote screen', () => {
    const wrapper = render({ connected: true, screen: 'remote' });
    const btn = wrapper.find('.astros-mobile-top-bar__toggle');
    expect(btn.text()).toContain('Connected');
    expect(btn.classes()).toContain('astros-mobile-top-bar__toggle--connected');
  });

  it('shows offline + red styling when disconnected on the remote screen', () => {
    const wrapper = render({ connected: false, screen: 'remote' });
    const btn = wrapper.find('.astros-mobile-top-bar__toggle');
    expect(btn.text()).toContain('Offline');
    expect(btn.classes()).toContain('astros-mobile-top-bar__toggle--offline');
  });

  it('reads "Remote" on the status screen but keeps the connection color', () => {
    const wrapper = render({ connected: true, screen: 'status' });
    const btn = wrapper.find('.astros-mobile-top-bar__toggle');
    expect(btn.text()).toContain('Remote');
    // Color still reflects connection, not the screen.
    expect(btn.classes()).toContain('astros-mobile-top-bar__toggle--connected');
  });

  it('emits toggle when tapped', async () => {
    const wrapper = render({ connected: true, screen: 'remote' });
    await wrapper.find('.astros-mobile-top-bar__toggle').trigger('click');
    expect(wrapper.emitted('toggle')).toHaveLength(1);
  });

  // T-045: the way back to the desktop pages, so the mobile view never strands
  // anyone, whatever the device or width.
  describe('the Desktop view button', () => {
    const desktopViewButton = (wrapper: ReturnType<typeof render>) =>
      wrapper.find('button[aria-label="Desktop view"]');

    // Unlike the navbar's Mobile view button, it never depends on the client.
    it.each([
      ['a phone at 320 px', 'remote', PHONE_UA, 320],
      ['a phone at 320 px', 'status', PHONE_UA, 320],
      ['a desktop browser at 767 px', 'remote', DESKTOP_UA, 767],
      ['a desktop browser at 1280 px', 'status', DESKTOP_UA, 1280],
    ] as const)('shows for %s on the %s screen', (_client, screen, userAgent, width) => {
      setClientForm(userAgent, width);
      const wrapper = render({ connected: false, screen });
      expect(desktopViewButton(wrapper).exists()).toBe(true);
    });

    it('emits desktopView and not toggle when tapped', async () => {
      const wrapper = render({ connected: true, screen: 'remote' });
      await desktopViewButton(wrapper).trigger('click');
      expect(wrapper.emitted('desktopView')).toHaveLength(1);
      expect(wrapper.emitted('toggle')).toBeUndefined();
    });

    it('shows its label beside a monitor icon hidden from screen readers', () => {
      const button = desktopViewButton(render({ connected: true, screen: 'remote' }));
      expect(button.text()).toBe('Desktop view');
      expect(button.find('svg').attributes('aria-hidden')).toBe('true');
    });
  });
});
