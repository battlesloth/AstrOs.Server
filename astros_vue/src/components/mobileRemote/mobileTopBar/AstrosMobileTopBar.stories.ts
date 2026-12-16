import { type Meta, type StoryObj } from '@storybook/vue3';
import AstrosMobileTopBar from './AstrosMobileTopBar.vue';

const meta: Meta<typeof AstrosMobileTopBar> = {
  title: 'MobileRemote/AstrosMobileTopBar',
  component: AstrosMobileTopBar,
  argTypes: {
    connected: { control: 'boolean' },
    screen: { control: 'select', options: ['remote', 'status'] },
  },
  render: (args) => ({
    components: { AstrosMobileTopBar },
    setup: () => ({ args }),
    template: `<AstrosMobileTopBar
      v-bind="args"
      @toggle="() => console.log('toggle')"
      @desktop-view="() => console.log('desktopView')"
    />`,
  }),
};
export default meta;

type Story = StoryObj<typeof AstrosMobileTopBar>;

// Every story shows the blue Desktop view button at the right end: it leaves
// the mobile view for the Status page, on both screens.

// Connected on the remote screen → green toggle reading the connection status.
export const ConnectedRemote: Story = { args: { connected: true, screen: 'remote' } };

// Disconnected → red toggle reading "Offline".
export const OfflineRemote: Story = { args: { connected: false, screen: 'remote' } };

// On the status screen the toggle reads "Remote" but keeps the connection color.
export const ConnectedStatus: Story = { args: { connected: true, screen: 'status' } };

// The narrowest phone: the bar still fits on one row, with the Desktop view
// button down to its icon (its name stays, as an aria-label). The bar hides
// the label by its own width, so this 320 px box shows the icon-only button
// at any preview size.
export const Narrow320: Story = {
  args: { connected: true, screen: 'remote' },
  render: (args) => ({
    components: { AstrosMobileTopBar },
    setup: () => ({ args }),
    template: `<div style="width: 320px">
      <AstrosMobileTopBar
        v-bind="args"
        @toggle="() => console.log('toggle')"
        @desktop-view="() => console.log('desktopView')"
      />
    </div>`,
  }),
};
