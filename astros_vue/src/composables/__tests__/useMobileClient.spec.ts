import { describe, it, expect, afterEach } from 'vitest';
import { defineComponent, isReadonly, nextTick, type Ref } from 'vue';
import { mount, type VueWrapper } from '@vue/test-utils';
import { useMobileClient } from '@/composables/useMobileClient';
import { DESKTOP_UA, PHONE_UA, resizeWindow, setClientForm } from '@/__tests__/clientForm';

// A probe left mounted keeps its resize listener, so each test's probes are
// unmounted after it. Not `enableAutoUnmount`: one test unmounts its own, and a
// second unmount warns.
const mounted = new Set<VueWrapper>();

afterEach(() => {
  mounted.forEach((wrapper) => wrapper.unmount());
  mounted.clear();
});

function unmountProbe(wrapper: VueWrapper) {
  wrapper.unmount();
  mounted.delete(wrapper);
}

function mountProbe() {
  let mobile: Readonly<Ref<boolean>> | undefined;
  const Probe = defineComponent({
    setup() {
      mobile = useMobileClient();
      return () => null;
    },
  });
  const wrapper = mount(Probe);
  mounted.add(wrapper);
  return { wrapper, mobile: mobile! };
}

describe('useMobileClient', () => {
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
    unmountProbe(wrapper);

    resizeWindow(500);
    await nextTick();
    expect(mobile.value).toBe(false);
  });

  it('cannot be written by its caller', () => {
    setClientForm(DESKTOP_UA, 1024);
    expect(isReadonly(mountProbe().mobile)).toBe(true);
  });
});
