import { describe, it, expect, beforeEach } from 'vitest';
import { mount } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import { createPinia, setActivePinia } from 'pinia';
import enUS from '@/locales/enUS.json';
import AstrosEspModule from '../AstrosEspModule.vue';
import AstrosUartModule from '../uart/AstrosUartModule.vue';
import { useLocationStore } from '@/stores/location';
import { Location, ModuleSubType } from '@/enums';
import type { ControllerLocation } from '@/models';
import type { ServoTestEvent } from '@/models/events';

const i18n = createI18n({ legacy: false, locale: 'en-US', messages: { 'en-US': enUS } });

// One serial module, so the view renders an AstrosUartModule to emit from.
function coreLocation(): ControllerLocation {
  return {
    id: 'core-location-id',
    locationName: Location.CORE,
    controller: { id: 'core-controller', name: 'Ashoka', address: 'AA:BB:CC:DD:EE:02' },
    uartModules: [{ id: 'uart-1' }],
    i2cModules: [],
  } as unknown as ControllerLocation;
}

// What a Maestro channel's Test emits: it doesn't know its controller.
function channelEvent(): ServoTestEvent {
  return {
    controllerAddress: '',
    controllerName: '',
    moduleSubType: ModuleSubType.MAESTRO,
    moduleIdx: 0,
    channelNumber: 3,
    homePosition: 1500,
  };
}

describe('AstrosEspModule servo test', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  // The servo test modal reads the controller's firmware status by location (T-041).
  it('fills in the controller and its location', async () => {
    useLocationStore().setLocation(Location.CORE, coreLocation());
    const wrapper = mount(AstrosEspModule, {
      props: { locationEnum: Location.CORE, parentTestId: 'core' },
      shallow: true,
      global: { plugins: [i18n] },
    });

    wrapper.findComponent(AstrosUartModule).vm.$emit('servoTest', channelEvent());

    expect(wrapper.emitted('openServoTestModal')).toEqual([
      [
        {
          ...channelEvent(),
          controllerAddress: 'AA:BB:CC:DD:EE:02',
          controllerName: 'Ashoka',
          location: Location.CORE,
        },
      ],
    ]);
  });
});
