// T-045: the navbar offers the mobile view where the app used to switch to it
// by itself (a phone or tablet user-agent, or a window under 768 px), and
// nowhere else.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { nextTick } from 'vue';
import { createI18n } from 'vue-i18n';
import { createMemoryHistory, createRouter, type Router } from 'vue-router';
import enUS from '@/locales/enUS.json';
import { DESKTOP_UA, PHONE_UA, resizeWindow, setClientForm } from '@/__tests__/clientForm';

vi.mock('@/api/apiService', () => ({ default: { clearToken: vi.fn() } }));

import apiService from '@/api/apiService';
import AstrosLayout from '../AstrosLayout.vue';

// A layout left mounted keeps its resize listener.
enableAutoUnmount(afterEach);

const i18n = createI18n({ legacy: false, locale: 'en-US', messages: { 'en-US': enUS } });

function mountLayout(): { wrapper: VueWrapper; router: Router } {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/:pathMatch(.*)*', component: { render: () => null } }],
  });
  const wrapper = mount(AstrosLayout, {
    global: {
      plugins: [i18n, router],
      stubs: { AstrosSystemStatusBanner: true, AstrosLockStateBanner: true },
    },
  });
  return { wrapper, router };
}

// By its accessible name, which holds when a narrow navbar hides the label.
function mobileViewButton(wrapper: VueWrapper) {
  return wrapper.find('button[aria-label="Mobile view"]');
}

describe('AstrosLayout: the Mobile view button', () => {
  it('is not offered to a desktop browser at 1024 px', () => {
    setClientForm(DESKTOP_UA, 1024);
    expect(mobileViewButton(mountLayout().wrapper).exists()).toBe(false);
  });

  it('is offered at 767 px, and opens /mobile', async () => {
    setClientForm(DESKTOP_UA, 767);
    const { wrapper, router } = mountLayout();
    await mobileViewButton(wrapper).trigger('click');
    await flushPromises();
    expect(router.currentRoute.value.fullPath).toBe('/mobile');
  });

  it('is offered to a phone at 1024 px', () => {
    setClientForm(PHONE_UA, 1024);
    expect(mobileViewButton(mountLayout().wrapper).exists()).toBe(true);
  });

  it('shows and hides as the window resizes across 768 px', async () => {
    setClientForm(DESKTOP_UA, 1024);
    const { wrapper } = mountLayout();

    resizeWindow(767);
    await nextTick();
    expect(mobileViewButton(wrapper).exists()).toBe(true);

    resizeWindow(768);
    await nextTick();
    expect(mobileViewButton(wrapper).exists()).toBe(false);
  });

  it('shows its label beside a phone icon hidden from screen readers', () => {
    setClientForm(PHONE_UA, 390);
    const button = mobileViewButton(mountLayout().wrapper);
    expect(button.text()).toBe('Mobile view');
    expect(button.find('svg').attributes('aria-hidden')).toBe('true');
  });
});

// Logout shares the layout's router with Mobile view (useRouter()).
describe('AstrosLayout: Logout', () => {
  it('clears the token and opens /auth', async () => {
    vi.mocked(apiService.clearToken).mockReset();
    const { wrapper, router } = mountLayout();
    const logout = wrapper.findAll('button').find((b) => b.text() === 'Logout');
    await logout!.trigger('click');
    await flushPromises();
    expect(apiService.clearToken).toHaveBeenCalledTimes(1);
    expect(router.currentRoute.value.fullPath).toBe('/auth');
  });
});
