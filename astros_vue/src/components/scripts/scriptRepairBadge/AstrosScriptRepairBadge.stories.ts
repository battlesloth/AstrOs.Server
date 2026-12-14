import type { Meta, StoryObj } from '@storybook/vue3';
import AstrosScriptRepairBadge from './AstrosScriptRepairBadge.vue';

const meta = {
  title: 'Components/Scripts/ScriptRepairBadge',
  component: AstrosScriptRepairBadge,
  parameters: {
    layout: 'padded',
  },
  tags: ['autodocs'],
} satisfies Meta<typeof AstrosScriptRepairBadge>;

export default meta;
type Story = StoryObj<typeof meta>;

// The Scripts page's row and the playlist editor's Script track.
export const Script: Story = {
  args: {
    label: 'Needs repair',
    hint: 'Open the script to fix its channels',
  },
};

// The Playlists page's row: no hint.
export const Playlist: Story = {
  args: {
    label: 'A script needs repair',
  },
};
