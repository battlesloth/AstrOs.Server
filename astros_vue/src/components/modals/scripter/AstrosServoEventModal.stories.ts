import type { Meta, StoryObj } from '@storybook/vue3';
import { fn } from 'storybook/test';
import AstrosServoEventModal from './AstrosServoEventModal.vue';
import type { ScriptEvent, MaestroEvent, RandomMaestroEvent } from '@/models';
import { ModuleType, ModuleSubType, ModalMode } from '@/enums';

const meta = {
  title: 'Components/Modals/Scripter/ServoEventModal',
  component: AstrosServoEventModal,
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
} satisfies Meta<typeof AstrosServoEventModal>;

export default meta;
type Story = StoryObj<typeof meta>;

const createScriptEvent = (
  time: number = 0,
  position: number = 0,
  speed: number = 0,
  acceleration: number = 0,
): ScriptEvent => {
  const event: MaestroEvent = {
    channel: 0,
    isServo: true,
    position,
    speed,
    acceleration,
  };

  return {
    id: 'event-1',
    scriptChannel: 'channel-1',
    moduleType: ModuleType.UART,
    moduleSubType: ModuleSubType.MAESTRO,
    time,
    endTime: null,
    event,
  };
};

export const AddMode: Story = {
  args: {
    mode: ModalMode.ADD,
    scriptEvent: createScriptEvent(),
  },
};

export const EditMode: Story = {
  args: {
    mode: ModalMode.EDIT,
    scriptEvent: createScriptEvent(5, 50, 100, 50),
  },
};

export const EditModeHome: Story = {
  args: {
    mode: ModalMode.EDIT,
    scriptEvent: createScriptEvent(2, -1, 255, 255),
  },
};

export const EditModeUnlimited: Story = {
  args: {
    mode: ModalMode.EDIT,
    scriptEvent: createScriptEvent(10, 75, 0, 0),
  },
};

export const EditModeFullSpeed: Story = {
  args: {
    mode: ModalMode.EDIT,
    scriptEvent: createScriptEvent(3, 100, 255, 128),
  },
};

const createSpanEvent = (overrides: Partial<RandomMaestroEvent> = {}): ScriptEvent => ({
  id: 'span-1',
  scriptChannel: 'channel-1',
  moduleType: ModuleType.UART,
  moduleSubType: ModuleSubType.MAESTRO,
  time: 12,
  endTime: 17,
  event: {
    channel: 0,
    isServo: true,
    minGapMs: 400,
    maxGapMs: 2000,
    minPos: 20,
    maxPos: 100,
    minMove: 15,
    maxMove: 60,
    minSpeed: 20,
    maxSpeed: 60,
    ...overrides,
  },
});

// An existing span: it opens in Random. The hint adds the slow note, since
// speed is set.
export const Random: Story = {
  args: {
    mode: ModalMode.EDIT,
    scriptEvent: createSpanEvent(),
    channelEvents: [
      { id: 'span-1', time: 12, endTime: 17 },
      { id: 'next', time: 20, endTime: null },
    ],
  },
};

// Stored values that break three rules: an error under a field (Max time)
// and under two rows (position, speed).
export const RandomWithErrors: Story = {
  args: {
    mode: ModalMode.EDIT,
    scriptEvent: createSpanEvent({
      maxGapMs: 6000,
      minPos: 80,
      maxPos: 20,
      minSpeed: 60,
      maxSpeed: 20,
    }),
    channelEvents: [{ id: 'span-1', time: 12, endTime: 17 }],
  },
};

// A point inside a span: Single mode refuses the time, and there's no room
// for a span either.
export const SingleInsideSpan: Story = {
  args: {
    mode: ModalMode.ADD,
    scriptEvent: createScriptEvent(14, 50),
    channelEvents: [{ id: 'span-1', time: 12, endTime: 17 }],
  },
};
