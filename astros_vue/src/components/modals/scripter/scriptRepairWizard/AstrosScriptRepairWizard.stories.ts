import type { Meta, StoryObj } from '@storybook/vue3';
import { fn, userEvent, within } from 'storybook/test';
import AstrosScriptRepairWizard from './AstrosScriptRepairWizard.vue';
import {
  Location,
  ModuleSubType,
  ModuleType,
  ScriptChannelState,
  ScriptChannelType,
} from '@/enums';
import type {
  BaseChannel,
  ChannelDetails,
  GpioChannel,
  MaestroChannel,
  ModuleChannelType,
  ScriptChannel,
  ScriptChannelLabel,
  ScriptEvent,
} from '@/models';

// The repair wizard on the script "Greeting", as in Jeff's approved mockup
// (2026-12-13): six broken channels in the store's order. targetsFor stands
// in for the store's repairTargets.

const PLACEHOLDER: BaseChannel = {
  id: '',
  parentId: '',
  channelName: '',
  enabled: false,
  moduleType: ModuleType.NONE,
  moduleSubType: ModuleSubType.NONE,
};

function maestro(channelNumber: number, isServo: boolean, enabled = true): MaestroChannel {
  return {
    id: `maestro-${channelNumber}`,
    parentId: 'board-1',
    channelName: `Channel ${channelNumber}`,
    enabled,
    moduleType: ModuleType.UART,
    moduleSubType: ModuleSubType.MAESTRO,
    channelNumber,
    isServo,
    minPos: 500,
    maxPos: 2500,
    homePos: 1500,
    inverted: false,
    releaseMs: 0,
  };
}

const utilityArmGpio: GpioChannel = {
  id: 'gpio-4',
  parentId: 'loc-core',
  channelName: 'Utility Arm',
  enabled: false,
  moduleType: ModuleType.GPIO,
  moduleSubType: ModuleSubType.GENERIC_GPIO,
  channelNumber: 4,
  defaultHigh: false,
};

function events(lane: string, times: number[], subType: ModuleSubType, channel?: number) {
  return Object.fromEntries(
    times.map((time, i): [string, ScriptEvent] => [
      `${lane}-${i}`,
      {
        id: `${lane}-${i}`,
        scriptChannel: lane,
        moduleType: subType === ModuleSubType.MAESTRO ? ModuleType.UART : ModuleType.GPIO,
        moduleSubType: subType,
        time,
        endTime: null,
        event: (subType === ModuleSubType.MAESTRO
          ? { channel, isServo: true, position: 1500, speed: 0, acceleration: 0 }
          : { setHigh: true }) as ScriptEvent['event'],
      },
    ]),
  );
}

function lane(
  id: string,
  channelType: ScriptChannelType,
  channelState: ScriptChannelState,
  label: ScriptChannelLabel | null,
  moduleChannel: ModuleChannelType,
  laneEvents: Record<string, ScriptEvent>,
): ScriptChannel {
  return {
    id,
    scriptId: 'greeting',
    channelType,
    parentModuleId: '',
    moduleChannelId: moduleChannel.id,
    moduleChannelType: '',
    moduleChannel,
    maxDuration: 0,
    events: laneEvents,
    label,
    channelState,
  };
}

const leftTilt = lane(
  'left-tilt',
  ScriptChannelType.SERVO,
  ScriptChannelState.TypeChanged,
  { channelName: 'Left Tilt', locationName: Location.BODY, moduleName: 'Body Maestro' },
  maestro(5, false),
  events('left-tilt', [1, 2, 3, 4, 5, 6, 7, 8], ModuleSubType.MAESTRO, 5),
);

const utilityArm = lane(
  'utility-arm',
  ScriptChannelType.GPIO,
  ScriptChannelState.Disabled,
  { channelName: 'Utility Arm', locationName: Location.CORE, moduleName: null },
  utilityArmGpio,
  events('utility-arm', [1, 2, 3], ModuleSubType.GENERIC_GPIO),
);

const unnamed = lane(
  'unnamed',
  ScriptChannelType.SERVO,
  ScriptChannelState.Disabled,
  { channelName: '', locationName: Location.CORE, moduleName: 'Core Maestro' },
  maestro(2, true, false),
  events('unnamed', [1, 2], ModuleSubType.MAESTRO, 2),
);

const periscope = lane(
  'periscope',
  ScriptChannelType.KANGAROO,
  ScriptChannelState.Missing,
  { channelName: 'Periscope', locationName: Location.DOME, moduleName: 'Periscope' },
  PLACEHOLDER,
  {},
);

const piePanel = lane(
  'pie-panel',
  ScriptChannelType.SERVO,
  ScriptChannelState.Missing,
  { channelName: 'Pie Panel 1', locationName: Location.DOME, moduleName: 'Dome Maestro' },
  PLACEHOLDER,
  events('pie-panel', [1, 2, 3, 4, 5, 6], ModuleSubType.MAESTRO, 2),
);

const noLabel = lane(
  'no-label',
  ScriptChannelType.SERVO,
  ScriptChannelState.Missing,
  null,
  PLACEHOLDER,
  events('no-label', [0.5, 1.8, 2.4, 4, 6.2, 9.1, 12.5], ModuleSubType.MAESTRO, 7),
);

function details(
  id: string,
  name: string,
  locationName: string,
  scriptChannelType: ScriptChannelType,
): ChannelDetails {
  return {
    id,
    name,
    locationId: `loc-${locationName}`,
    locationName,
    available: true,
    scriptChannelType,
  };
}

const SERVO_TARGETS = [
  details('left-tilt-2', 'Left Tilt 2', 'body', ScriptChannelType.SERVO),
  details('channel-9', 'Channel 9', 'body', ScriptChannelType.SERVO),
  details('holo-tilt', 'Holo Tilt', 'dome', ScriptChannelType.SERVO),
];

const DIGITAL_TARGETS = [
  details('channel-4', 'Channel 4', 'core', ScriptChannelType.GPIO),
  details('dome-lights', 'Dome Lights', 'dome', ScriptChannelType.GPIO),
  details('spare-out-2', 'Spare Out 2', 'core', ScriptChannelType.GPIO),
];

const ALL = [leftTilt, utilityArm, unnamed, periscope, piePanel, noLabel];

// free channels of the lane's kind, less the targets picked on other steps;
// no free Kangaroo X2 channel
function targetsFor(scriptChannelId: string, exclude: readonly string[]): ChannelDetails[] {
  const channel = ALL.find((ch) => ch.id === scriptChannelId);
  const list =
    channel?.channelType === ScriptChannelType.SERVO
      ? SERVO_TARGETS
      : channel?.channelType === ScriptChannelType.GPIO
        ? DIGITAL_TARGETS
        : [];
  return list.filter((d) => !exclude.includes(d.id));
}

const meta = {
  title: 'Components/Modals/Scripter/ScriptRepairWizard',
  component: AstrosScriptRepairWizard,
  parameters: {
    layout: 'fullscreen',
  },
  args: {
    scriptName: 'Greeting',
    channels: ALL,
    targetsFor,
    onApply: fn(),
    onCancel: fn(),
  },
  tags: ['autodocs'],
} satisfies Meta<typeof AstrosScriptRepairWizard>;

export default meta;
type Story = StoryObj<typeof meta>;

// Step 1 of 6: a servo channel switched to digital.
export const SixBrokenChannels: Story = {};

export const Disabled: Story = {
  args: { channels: [utilityArm] },
};

export const ModuleDeleted: Story = {
  args: { channels: [piePanel] },
};

export const TypeChanged: Story = {
  args: { channels: [leftTilt] },
};

// An empty channel name, shown as "<No Name>".
export const NoName: Story = {
  args: { channels: [unnamed] },
};

// No free channel of the kind: only Remove.
export const NoFreeChannel: Story = {
  args: { channels: [periscope] },
};

// No label was saved: the type, the Maestro number and the event times.
export const NoSavedName: Story = {
  args: { channels: [noLabel] },
};

// Every step answered: reassign, remove, then the summary.
export const Summary: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const steps: (string | null)[] = ['channel-9', 'channel-4', null, null, 'holo-tilt', null];
    for (const targetId of steps) {
      if (targetId) {
        await userEvent.selectOptions(canvas.getByRole('combobox'), targetId);
        await userEvent.click(canvas.getByRole('button', { name: 'Reassign' }));
      } else {
        await userEvent.click(canvas.getByRole('button', { name: 'Remove channel' }));
      }
    }
  },
};
