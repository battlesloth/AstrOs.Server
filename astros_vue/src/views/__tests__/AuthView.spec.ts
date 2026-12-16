// T-045's Contract: login still lands on `/` (the Status page), for the
// clients that were once sent to /mobile too.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { DESKTOP_UA, PHONE_UA, setClientForm } from '@/__tests__/clientForm';

vi.mock('@/router', () => ({ default: { push: vi.fn() } }));
vi.mock('@/api/apiService', () => ({ default: { post: vi.fn(), setToken: vi.fn() } }));

import router from '@/router';
import apiService from '@/api/apiService';
import AuthView from '../AuthView.vue';

describe('AuthView', () => {
  beforeEach(() => {
    vi.mocked(router.push).mockReset();
    vi.mocked(apiService.post).mockReset();
    vi.mocked(apiService.setToken).mockReset();
    // It logs each login.
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  it.each([
    ['a phone at 390 px', PHONE_UA, 390],
    ['a desktop browser at 767 px', DESKTOP_UA, 767],
  ] as const)('lands %s on / after login', async (_client, userAgent, width) => {
    setClientForm(userAgent, width);
    vi.mocked(apiService.post).mockResolvedValue({ token: 'a-token' });
    const wrapper = mount(AuthView, { global: { stubs: { AstrosLogin: true } } });

    wrapper.findComponent({ name: 'AstrosLogin' }).vm.$emit('login');
    await flushPromises();

    expect(apiService.setToken).toHaveBeenCalledWith('a-token');
    expect(vi.mocked(router.push).mock.calls).toEqual([['/']]);
  });
});
