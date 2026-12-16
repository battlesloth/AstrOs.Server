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
function controllerLocation(location: Location, name: string, address: string) {
  return {
    id: `${location}-location-id`,
    locationName: location,
    controller: { id: `${location}-controller`, name, address },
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
  it.each([
    [Location.BODY, 'master', '00:00:00:00:00:00'],
    [Location.CORE, 'Ashoka', 'AA:BB:CC:DD:EE:02'],
    [Location.DOME, 'Kenobi', 'AA:BB:CC:DD:EE:03'],
  ])('fills in the %s controller and its location', async (location, name, address) => {
    useLocationStore().setLocation(location, controllerLocation(location, name, address));
    const wrapper = mount(AstrosEspModule, {
      props: { locationEnum: location, parentTestId: location },
      shallow: true,
      global: { plugins: [i18n] },
    });

    wrapper.findComponent(AstrosUartModule).vm.$emit('servoTest', channelEvent());

    expect(wrapper.emitted('openServoTestModal')).toEqual([
      [{ ...channelEvent(), controllerAddress: address, controllerName: name, location }],
    ]);
  });
});
