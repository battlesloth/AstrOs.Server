import { describe, it, expect, afterEach } from 'vitest';
import { defineComponent, isReadonly, nextTick, type Ref } from 'vue';
import { enableAutoUnmount, mount } from '@vue/test-utils';
import { useMobileClient } from '@/composables/useMobileClient';
import {
  DESKTOP_UA,
  PHONE_UA,
  resetClientForm,
  resizeWindow,
  setClientForm,
} from '@/__tests__/clientForm';

// A probe left mounted keeps its resize listener.
enableAutoUnmount(afterEach);

function mountProbe() {
  let mobile: Readonly<Ref<boolean>> | undefined;
  const Probe = defineComponent({
    setup() {
      mobile = useMobileClient();
      return () => null;
    },
  });
  const wrapper = mount(Probe);
  return { wrapper, mobile: mobile! };
}

describe('useMobileClient', () => {
  afterEach(() => {
    resetClientForm();
  });

  it('starts from the user-agent and window width', () => {
    setClientForm(DESKTOP_UA, 1024);
    expect(mountProbe().mobile.value).toBe(false);

    setClientForm(DESKTOP_UA, 767);
    expect(mountProbe().mobile.value).toBe(true);

    setClientForm(PHONE_UA, 1024);
    expect(mountProbe().mobile.value).toBe(true);
  });

  it('follows the window across 768 px as it resizes', async () => {
    setClientForm(DESKTOP_UA, 1024);
    const { mobile } = mountProbe();

    resizeWindow(767);
    await nextTick();
    expect(mobile.value).toBe(true);

    resizeWindow(768);
    await nextTick();
    expect(mobile.value).toBe(false);
  });

  it('stops following the window once its component unmounts', async () => {
    setClientForm(DESKTOP_UA, 1024);
    const { wrapper, mobile } = mountProbe();
    wrapper.unmount();

    resizeWindow(500);
    await nextTick();
    expect(mobile.value).toBe(false);
  });

  it('cannot be written by its caller', () => {
    setClientForm(DESKTOP_UA, 1024);
    expect(isReadonly(mountProbe().mobile)).toBe(true);
  });
});
