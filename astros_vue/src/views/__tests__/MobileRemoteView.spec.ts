import { describe, it, expect, beforeEach, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import { createPinia, type Pinia } from 'pinia';

vi.mock('@/api/apiService', () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), clearToken: vi.fn() },
}));

const pushMock = vi.fn();
vi.mock('vue-router', () => ({ useRouter: () => ({ push: pushMock }) }));

const toastErrorMock = vi.fn();
const toastWarningMock = vi.fn();
vi.mock('@/composables/useToast', () => ({
  useToast: () => ({
    error: toastErrorMock,
    success: vi.fn(),
    info: vi.fn(),
    warning: toastWarningMock,
    addToast: vi.fn(),
    removeToast: vi.fn(),
    toasts: { value: [] },
  }),
}));

import apiService from '@/api/apiService';
import MobileRemoteView from '../MobileRemoteView.vue';
import AstrosMobileRemote from '@/components/mobileRemote/mobileRemote/AstrosMobileRemote.vue';
import AstrosMobileStatus from '@/components/mobileRemote/mobileStatus/AstrosMobileStatus.vue';
import AstrosMobileTopBar from '@/components/mobileRemote/mobileTopBar/AstrosMobileTopBar.vue';
import enUS from '@/locales/enUS.json';
import {
  SCRIPTS_RUN,
  PLAYLISTS_RUN,
  PANIC_STOP,
  PANIC_CLEAR,
  REMOTE_CONFIG,
} from '@/api/endpoints';
import { createDefaultPage, useRemoteControlStore } from '@/stores/remoteControl';

const apiGet = apiService.get as ReturnType<typeof vi.fn>;
const apiPost = apiService.post as ReturnType<typeof vi.fn>;
const apiClearToken = apiService.clearToken as ReturnType<typeof vi.fn>;

const i18n = createI18n({ legacy: false, locale: 'en-US', messages: { 'en-US': enUS } });

function mountView(pinia: Pinia = createPinia()) {
  return mount(MobileRemoteView, {
    global: {
      plugins: [pinia, i18n],
      stubs: { 'v-icon': { template: '<span></span>' } },
    },
  });
}

describe('MobileRemoteView', () => {
  beforeEach(() => {
    apiGet.mockReset();
    apiPost.mockReset();
    apiClearToken.mockReset();
    pushMock.mockReset();
    toastErrorMock.mockReset();
    toastWarningMock.mockReset();
    // loadRemoteControl parses this as the (empty) saved config → seeds a page.
    apiGet.mockResolvedValue('[]');
    apiPost.mockResolvedValue(undefined);
  });

  it('runs a script when a script button is pressed', async () => {
    const wrapper = mountView();
    await flushPromises();
    wrapper
      .findComponent(AstrosMobileRemote)
      .vm.$emit('press', { id: 's-1', name: 'Wave', type: 'script' });
    await flushPromises();
    expect(apiGet).toHaveBeenCalledWith(SCRIPTS_RUN, { id: 's-1' });
    expect(toastErrorMock).not.toHaveBeenCalled();
    expect(toastWarningMock).not.toHaveBeenCalled();
  });

  it('runs a playlist when a playlist button is pressed', async () => {
    const wrapper = mountView();
    await flushPromises();
    wrapper
      .findComponent(AstrosMobileRemote)
      .vm.$emit('press', { id: 'p-1', name: 'Show', type: 'playlist' });
    await flushPromises();
    expect(apiGet).toHaveBeenCalledWith(PLAYLISTS_RUN, { id: 'p-1' });
    expect(toastErrorMock).not.toHaveBeenCalled();
    expect(toastWarningMock).not.toHaveBeenCalled();
  });

  it('sends panic stop on the panic event', async () => {
    const wrapper = mountView();
    await flushPromises();
    wrapper.findComponent(AstrosMobileRemote).vm.$emit('panic');
    await flushPromises();
    expect(apiPost).toHaveBeenCalledWith(PANIC_STOP, {});
  });

  it('sends panic clear on the clear-panic event', async () => {
    const wrapper = mountView();
    await flushPromises();
    wrapper.findComponent(AstrosMobileRemote).vm.$emit('clearPanic');
    await flushPromises();
    expect(apiPost).toHaveBeenCalledWith(PANIC_CLEAR, {});
  });

  it('shows an error toast when panic clear fails', async () => {
    const wrapper = mountView();
    await flushPromises();
    apiPost.mockRejectedValueOnce(new Error('server down'));
    wrapper.findComponent(AstrosMobileRemote).vm.$emit('clearPanic');
    await flushPromises();
    expect(toastErrorMock).toHaveBeenCalledTimes(1);
  });

  it('toggles between the remote and status screens', async () => {
    const wrapper = mountView();
    await flushPromises();
    expect(wrapper.findComponent(AstrosMobileRemote).exists()).toBe(true);
    expect(wrapper.findComponent(AstrosMobileStatus).exists()).toBe(false);

    wrapper.findComponent(AstrosMobileTopBar).vm.$emit('toggle');
    await flushPromises();
    expect(wrapper.findComponent(AstrosMobileStatus).exists()).toBe(true);
    expect(wrapper.findComponent(AstrosMobileRemote).exists()).toBe(false);

    wrapper.findComponent(AstrosMobileTopBar).vm.$emit('toggle');
    await flushPromises();
    expect(wrapper.findComponent(AstrosMobileRemote).exists()).toBe(true);
  });

  it('shows an error toast when a command fails', async () => {
    const wrapper = mountView();
    await flushPromises();
    apiGet.mockRejectedValueOnce(new Error('server down')); // the run call fails
    wrapper
      .findComponent(AstrosMobileRemote)
      .vm.$emit('press', { id: 's-1', name: 'Wave', type: 'script' });
    await flushPromises();
    expect(toastErrorMock).toHaveBeenCalledTimes(1);
  });

  it('shows an error toast when panic stop fails', async () => {
    const wrapper = mountView();
    await flushPromises();
    apiPost.mockRejectedValueOnce(new Error('server down'));
    wrapper.findComponent(AstrosMobileRemote).vm.$emit('panic');
    await flushPromises();
    expect(toastErrorMock).toHaveBeenCalledTimes(1);
    // The e-stop failure toast is intentionally longer-lived than the default.
    expect(toastErrorMock).toHaveBeenCalledWith(expect.any(String), 6000);
  });

  it('shows an error toast when the remote config fails to load', async () => {
    apiGet.mockReset();
    apiGet.mockRejectedValue(new Error('config load failed'));
    mountView();
    await flushPromises();
    expect(toastErrorMock).toHaveBeenCalledTimes(1);
  });

  // The store is shared with the Remote page, which edits it in place, so
  // Mobile view from /remote arrives with its unsaved edits in the store.
  describe('unsaved Remote page edits', () => {
    const pageNames = (wrapper: ReturnType<typeof mountView>) =>
      wrapper
        .findComponent(AstrosMobileRemote)
        .props('pages')
        .map((page) => page.name);

    function piniaWithUnsavedEdit(): Pinia {
      const pinia = createPinia();
      const store = useRemoteControlStore(pinia);
      store.remoteControlPages = [{ ...createDefaultPage(0), name: 'Unsaved' }];
      // The precondition, so a broken helper can't make the [] checks vacuous.
      expect(store.remoteControlPages.map((page) => page.name)).toEqual(['Unsaved']);
      return pinia;
    }

    it('stay off the grid until the saved layout loads', async () => {
      let resolveLoad!: (body: string) => void;
      const pendingLoad = new Promise<string>((resolve) => (resolveLoad = resolve));
      apiGet.mockReset();
      apiGet.mockImplementation((url: string) =>
        url === REMOTE_CONFIG ? pendingLoad : Promise.resolve('[]'),
      );
      const wrapper = mountView(piniaWithUnsavedEdit());
      await flushPromises();
      expect(apiGet).toHaveBeenCalledWith(REMOTE_CONFIG);
      expect(pageNames(wrapper)).toEqual([]);
      resolveLoad(JSON.stringify([{ ...createDefaultPage(0), name: 'Saved' }]));
      await flushPromises();
      expect(pageNames(wrapper)).toEqual(['Saved']);
    });

    it('stay off the grid when the load fails, and Stop All stays', async () => {
      apiGet.mockReset();
      apiGet.mockRejectedValue(new Error('config load failed'));
      const wrapper = mountView(piniaWithUnsavedEdit());
      await flushPromises();
      expect(pageNames(wrapper)).toEqual([]);
      expect(toastErrorMock).toHaveBeenCalledTimes(1);
      expect(wrapper.find('.astros-mobile-remote__panic').exists()).toBe(true);
    });
  });

  // T-045: the top bar's Desktop view button leaves for the drawer's Status
  // link, from either screen.
  it.each([
    ['remote', 0],
    ['status', 1],
  ] as const)('opens /status on desktopView from the %s screen', async (_screen, toggles) => {
    const wrapper = mountView();
    await flushPromises();
    for (let i = 0; i < toggles; i++) {
      wrapper.findComponent(AstrosMobileTopBar).vm.$emit('toggle');
      await flushPromises();
    }
    expect(wrapper.findComponent(AstrosMobileStatus).exists()).toBe(toggles === 1);
    wrapper.findComponent(AstrosMobileTopBar).vm.$emit('desktopView');
    await flushPromises();
    expect(pushMock.mock.calls).toEqual([['/status']]);
  });

  // Through the real button too, so a renamed emit on either side shows here.
  it("opens /status when the top bar's Desktop view button is clicked", async () => {
    const wrapper = mountView();
    await flushPromises();
    await wrapper.find('button[aria-label="Desktop view"]').trigger('click');
    await flushPromises();
    expect(pushMock.mock.calls).toEqual([['/status']]);
  });

  it('logs out from the status screen', async () => {
    const wrapper = mountView();
    await flushPromises();
    wrapper.findComponent(AstrosMobileTopBar).vm.$emit('toggle'); // → status
    await flushPromises();
    wrapper.findComponent(AstrosMobileStatus).vm.$emit('logout');
    await flushPromises();
    expect(apiClearToken).toHaveBeenCalled();
    expect(pushMock).toHaveBeenCalledWith('/auth');
  });

  // T-040: a run refused while a controller reports firmware below the
  // minimum names the controller instead of the generic failure.
  describe('a run refused by the firmware gate', () => {
    // The reason is written out, not read from the enum: it is a wire code.
    const refusal = Object.assign(new Error('Request failed with status code 409'), {
      isAxiosError: true,
      response: {
        status: 409,
        data: {
          error: 'firmware_below_minimum',
          message: 'below',
          refused: [
            {
              location: 'dome',
              controllerName: 'Ashoka',
              reason: 'firmware_below_minimum',
              firmwareVersion: '1.2.2',
              minimum: '1.3.0',
            },
          ],
        },
      },
    });

    beforeEach(() => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    // 3 s, as the error toast it replaces: a stack of 10 s warnings would
    // cover Stop All at the bottom of the screen.
    it.each(['script', 'playlist'])(
      'warns once per refused controller for a %s, for 3 s, with no error toast',
      async (type) => {
        const wrapper = mountView();
        await flushPromises();
        apiGet.mockRejectedValueOnce(refusal); // the run call is refused
        wrapper
          .findComponent(AstrosMobileRemote)
          .vm.$emit('press', { id: 'x-1', name: 'Wave', type });
        await flushPromises();
        expect(toastWarningMock.mock.calls).toEqual([
          ['Ashoka: firmware 1.2.2 is older than 1.3.0, update its firmware first', 3_000],
        ]);
        expect(toastErrorMock).not.toHaveBeenCalled();
      },
    );
  });
});
