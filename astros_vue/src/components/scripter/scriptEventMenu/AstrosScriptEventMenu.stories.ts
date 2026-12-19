import type { Meta, StoryObj } from '@storybook/vue3';
import { fn } from 'storybook/test';
import AstrosScriptEventMenu from './AstrosScriptEventMenu.vue';

const meta = {
  title: 'Components/Scripter/ScriptEventMenu',
  component: AstrosScriptEventMenu,
  args: { x: 40, y: 40, onCopy: fn(), onClose: fn() },
} satisfies Meta<typeof AstrosScriptEventMenu>;

export default meta;
type Story = StoryObj<typeof meta>;

export const AtThePointer: Story = {};

// Opened past the window's corner, it stays inside.
export const AtTheCorner: Story = { args: { x: 10000, y: 10000 } };
