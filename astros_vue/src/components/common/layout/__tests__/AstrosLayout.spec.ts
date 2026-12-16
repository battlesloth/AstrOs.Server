// T-045: the navbar offers the mobile view where the app used to switch to it
// by itself (a phone, or a window under 768 px), and nowhere else.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { enableAutoUnmount, mount, type VueWrapper } from '@vue/test-utils';
import { nextTick } from 'vue';
import { createI18n } from 'vue-i18n';
import enUS from '@/locales/enUS.json';
import {
  DESKTOP_UA,
  PHONE_UA,
  resetClientForm,
  resizeWindow,
  setClientForm,
} from '@/__tests__/clientForm';

vi.mock('@/router', () => ({ default: { push: vi.fn() } }));
vi.mock('@/api/apiService', () => ({ default: { clearToken: vi.fn() } }));

import router from '@/router';
import AstrosLayout from '../AstrosLayout.vue';

// A layout left mounted keeps its resize listener.
enableAutoUnmount(afterEach);

const i18n = createI18n({ legacy: false, locale: 'en-US', messages: { 'en-US': enUS } });

function mountLayout() {
  return mount(AstrosLayout, {
    global: {
      plugins: [i18n],
      stubs: { AstrosSystemStatusBanner: true, AstrosLockStateBanner: true, RouterLink: true },
    },
  });
}

function mobileViewButton(wrapper: VueWrapper) {
  return wrapper.findAll('button').find((b) => b.text() === 'Mobile view');
}

describe('AstrosLayout: the Mobile view button', () => {
  afterEach(() => {
    resetClientForm();
    vi.mocked(router.push).mockReset();
  });

  it('is not offered to a desktop browser at 1024 px', () => {
    setClientForm(DESKTOP_UA, 1024);
    expect(mobileViewButton(mountLayout())).toBeUndefined();
  });

  it('is offered at 767 px, and opens /mobile', async () => {
    setClientForm(DESKTOP_UA, 767);
    const button = mobileViewButton(mountLayout());
    expect(button).toBeDefined();
    await button!.trigger('click');
    expect(router.push).toHaveBeenCalledWith('/mobile');
  });

  it('is offered to a phone at 1024 px', () => {
    setClientForm(PHONE_UA, 1024);
    expect(mobileViewButton(mountLayout())).toBeDefined();
  });

  it('shows and hides as the window resizes across 768 px', async () => {
    setClientForm(DESKTOP_UA, 1024);
    const wrapper = mountLayout();

    resizeWindow(767);
    await nextTick();
    expect(mobileViewButton(wrapper)).toBeDefined();

    resizeWindow(768);
    await nextTick();
    expect(mobileViewButton(wrapper)).toBeUndefined();
  });

  // A narrow navbar hides the label, so the name can't rest on it.
  it('names itself, and hides its phone icon from screen readers', () => {
    setClientForm(PHONE_UA, 390);
    const button = mobileViewButton(mountLayout())!;
    expect(button.attributes('aria-label')).toBe('Mobile view');
    expect(button.find('svg').attributes('aria-hidden')).toBe('true');
  });
});
