import { describe, it, expect } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import enUS from '@/locales/enUS.json';
import AstrosMaestroChannel from '@/components/modules/uart/submodules/AstrosMaestroChannel.vue';
import { ModuleSubType, ModuleType } from '@/enums';
import type { MaestroChannel } from '@/models';

function actuator(): MaestroChannel {
  return {
    id: 'ch-1',
    parentId: 'board-1',
    channelNumber: 1,
    channelName: 'Periscope lift',
    enabled: true,
    isServo: true,
    inverted: false,
    minPos: 500,
    maxPos: 2500,
    homePos: 1500,
    releaseMs: 15000,
    moduleType: ModuleType.UART,
    moduleSubType: ModuleSubType.MAESTRO,
  };
}

function mountChannel(channel: MaestroChannel): VueWrapper {
  const wrapper: VueWrapper = mount(AstrosMaestroChannel, {
    props: {
      channel,
      // Feed each emitted channel back, as a parent's v-model would.
      'onUpdate:channel': (next: MaestroChannel) => wrapper.setProps({ channel: next }),
      parentTestId: 'body',
    },
    global: {
      plugins: [
        createI18n({ legacy: false, locale: 'enUS', fallbackLocale: 'enUS', messages: { enUS } }),
      ],
    },
  });
  return wrapper;
}

const typeSelect = (wrapper: VueWrapper) => wrapper.find('[data-testid="body-maestro-ch-1-type"]');
function lastChannel(wrapper: VueWrapper): MaestroChannel | undefined {
  const updates = wrapper.emitted('update:channel') ?? [];
  return updates[updates.length - 1]?.[0] as MaestroChannel | undefined;
}

describe('AstrosMaestroChannel — release time', () => {
  it.each([
    ['digital', '2'],
    ['disabled', '0'],
  ])('keeps releaseMs when the channel is switched to %s', async (_label, value) => {
    const wrapper = mountChannel(actuator());

    await typeSelect(wrapper).setValue(value);

    expect(lastChannel(wrapper)?.releaseMs).toBe(15000);
  });

  it('shows the kept value again after a digital → servo switch', async () => {
    const wrapper = mountChannel(actuator());

    await typeSelect(wrapper).setValue('2');
    await typeSelect(wrapper).setValue('1');

    expect(lastChannel(wrapper)?.releaseMs).toBe(15000);
    const input = wrapper.find('[data-testid="body-maestro-ch-1-releaseMs"]');
    expect((input.element as HTMLInputElement).value).toBe('15.0');
  });

  it('writes an edited release time to the channel', async () => {
    const channel = actuator();
    const wrapper = mountChannel(channel);

    await wrapper.find('[data-testid="body-maestro-ch-1-releaseMs"]').setValue('7.5');

    expect(channel.releaseMs).toBe(7500);
  });
});
