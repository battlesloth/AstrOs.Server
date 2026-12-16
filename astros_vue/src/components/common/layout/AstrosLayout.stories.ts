import { type Meta, type StoryObj } from '@storybook/vue3';
import AstrosLayout from './AstrosLayout.vue';

const meta = {
  title: 'components/common/layout',
  component: AstrosLayout,
  render: (args: unknown) => ({
    components: { AstrosLayout },
    setup() {
      return { args };
    },
    template: '<AstrosLayout v-bind="args" />',
  }),
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          "The navbar's Mobile view button shows only where the desktop pages are cramped: a phone's browser, or a window under 768 px. In Storybook, narrow the preview below 768 px to see it; it shows and hides as the preview resizes.",
      },
    },
  },
  args: {},
  tags: ['autodocs'],
} satisfies Meta<typeof AstrosLayout>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Primary: Story = {
  args: {},
};
