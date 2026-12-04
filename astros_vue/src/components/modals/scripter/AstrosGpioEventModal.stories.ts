import type { Meta, StoryObj } from '@storybook/vue3';
import { fn } from 'storybook/test';
import { v4 as uuid } from 'uuid';
import AstrosGpioEventModal from './AstrosGpioEventModal.vue';
import { ModuleSubType, ModuleType, ModalMode } from '@/enums';
import type {
  GpioEvent,
  MaestroEvent,
  RandomGpioEvent,
  RandomMaestroEvent,
  ScriptEvent,
} from '@/models';

const meta = {
  title: 'Components/Modals/Scripter/GpioEventModal',
  component: AstrosGpioEventModal,
  parameters: {
    layout: 'centered',
  },
  args: {
    channelEvents: [],
    onSave: fn(),
    onRemove: fn(),
    onClose: fn(),
  },
  tags: ['autodocs'],
} satisfies Meta<typeof AstrosGpioEventModal>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    scriptEvent: getScriptEvent(ModuleSubType.GENERIC_GPIO, true),
    mode: ModalMode.ADD,
  },
};

export const GpioLow: Story = {
  args: {
    scriptEvent: getScriptEvent(ModuleSubType.GENERIC_GPIO, false),
    mode: ModalMode.ADD,
  },
};

export const MaestroHigh: Story = {
  args: {
    scriptEvent: getScriptEvent(ModuleSubType.MAESTRO, true),
    mode: ModalMode.ADD,
  },
};

export const MaestroLow: Story = {
  args: {
    scriptEvent: getScriptEvent(ModuleSubType.MAESTRO, false),
    mode: ModalMode.ADD,
  },
};

export const UndefinedEvent: Story = {
  args: {
    scriptEvent: getScriptEvent(ModuleSubType.MAESTRO, false, true),
    mode: ModalMode.ADD,
  },
};

export const EditMode: Story = {
  args: {
    scriptEvent: getScriptEvent(ModuleSubType.GENERIC_GPIO, true),
    mode: ModalMode.EDIT,
  },
};

function getScriptEvent(type: ModuleSubType, setHigh: boolean, undefinedEvt = false): ScriptEvent {
  let modType = ModuleType.GPIO;
  let evt: GpioEvent | MaestroEvent | undefined = { setHigh };

  switch (type) {
    case ModuleSubType.MAESTRO:
      modType = ModuleType.UART;
      evt = {
        channel: -1,
        isServo: false,
        position: setHigh ? 2500 : 500,
        speed: 0,
        acceleration: 0,
      };
      break;
    default:
      break;
  }

  return {
    id: uuid(),
    scriptChannel: uuid(),
    moduleType: modType,
    moduleSubType: type,
    time: 20,
    endTime: null,
    event: undefinedEvt ? undefined : evt,
  };
}

function getSpanEvent(type: ModuleSubType): ScriptEvent {
  const gpio: RandomGpioEvent = { minGapMs: 50, maxGapMs: 400 };
  const digital: RandomMaestroEvent = {
    channel: -1,
    isServo: false,
    minGapMs: 50,
    maxGapMs: 400,
    minPos: 0,
    maxPos: 0,
    minMove: 0,
    maxMove: null,
    speed: 0,
    acceleration: 0,
  };
  const isMaestro = type === ModuleSubType.MAESTRO;

  return {
    id: 'span-1',
    scriptChannel: 'channel-1',
    moduleType: isMaestro ? ModuleType.UART : ModuleType.GPIO,
    moduleSubType: type,
    time: 20,
    endTime: 24.5,
    event: isMaestro ? digital : gpio,
  };
}

// An existing span on an ESP GPIO channel: it opens in Random.
export const RandomGpio: Story = {
  args: {
    scriptEvent: getSpanEvent(ModuleSubType.GENERIC_GPIO),
    mode: ModalMode.EDIT,
    channelEvents: [{ id: 'span-1', time: 20, endTime: 24.5 }],
  },
};

// An existing span on a Maestro channel set as a digital output.
export const RandomMaestroDigital: Story = {
  args: {
    scriptEvent: getSpanEvent(ModuleSubType.MAESTRO),
    mode: ModalMode.EDIT,
    channelEvents: [{ id: 'span-1', time: 20, endTime: 24.5 }],
  },
};
