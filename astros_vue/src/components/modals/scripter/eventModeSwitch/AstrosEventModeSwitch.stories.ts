import type { Meta, StoryObj } from '@storybook/vue3';
import { ref } from 'vue';
import AstrosEventModeSwitch from './AstrosEventModeSwitch.vue';

// The Single / Random switch on its own. In the dialogs it sits above the
// form; Random is disabled when no span fits at the Single time.
const meta = {
  title: 'Components/Modals/Scripter/EventModeSwitch',
  component: AstrosEventModeSwitch,
  parameters: {
    layout: 'centered',
  },
  render: (args) => ({
    components: { AstrosEventModeSwitch },
    setup() {
      const random = ref(args.random);
      return { args, random };
    },
    template:
      '<AstrosEventModeSwitch v-model:random="random" :kind="args.kind" :random-disabled="args.randomDisabled" />',
  }),
  args: {
    kind: 'servo',
    random: false,
    randomDisabled: false,
  },
  tags: ['autodocs'],
} satisfies Meta<typeof AstrosEventModeSwitch>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Single: Story = {};

export const Random: Story = {
  args: { random: true },
};

// No span fits at the Single time: Random is disabled, with the reason.
export const NoRoom: Story = {
  args: { kind: 'gpio', randomDisabled: true },
};
