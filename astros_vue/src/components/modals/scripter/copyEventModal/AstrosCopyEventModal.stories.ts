import type { Meta, StoryObj } from '@storybook/vue3';
import { fn } from 'storybook/test';
import AstrosCopyEventModal from './AstrosCopyEventModal.vue';

const meta = {
  title: 'Components/Modals/Scripter/CopyEventModal',
  component: AstrosCopyEventModal,
  args: { channelName: 'Pie panel 1', onCopy: fn(), onClose: fn() },
} satisfies Meta<typeof AstrosCopyEventModal>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Point: Story = {
  args: {
    time: 12.5,
    endTime: null,
    targets: [
      { channelId: 'a', name: 'Pie panel 2', locationName: 'dome', conflict: null },
      {
        channelId: 'b',
        name: 'Pie panel 3',
        locationName: 'dome',
        conflict: { id: 'p', time: 12.5, endTime: null },
      },
      {
        channelId: 'c',
        name: 'Utility arm',
        locationName: 'body',
        conflict: { id: 's', time: 10, endTime: 15 },
      },
      { channelId: 'd', name: 'Periscope', locationName: 'dome', conflict: null },
    ],
  },
};

export const Span: Story = {
  args: {
    time: 10,
    endTime: 20,
    targets: [
      { channelId: 'a', name: 'Pie panel 2', locationName: 'dome', conflict: null },
      {
        channelId: 'b',
        name: 'Pie panel 3',
        locationName: 'dome',
        conflict: { id: 'p', time: 12.5, endTime: null },
      },
    ],
  },
};

export const ManyChannels: Story = {
  args: {
    time: 12.5,
    endTime: null,
    targets: Array.from({ length: 24 }, (_, i) => ({
      channelId: `ch-${i}`,
      name: `Channel ${i}`,
      locationName: 'body',
      conflict: null,
    })),
  },
};

export const NoOtherChannel: Story = { args: { time: 12.5, endTime: null, targets: [] } };
