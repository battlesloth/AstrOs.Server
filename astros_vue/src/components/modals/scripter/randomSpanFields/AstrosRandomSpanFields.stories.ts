import type { Meta, StoryObj } from '@storybook/vue3';
import { ref } from 'vue';
import AstrosRandomSpanFields from './AstrosRandomSpanFields.vue';
import { SpanFieldError } from '@/utils/spanRules';
import type { RandomSpanForm } from './types';

// The Random fields on their own. The dialogs pass the errors and the hint
// from useRandomSpanForm; here they are fixed, so typing doesn't update them.
const servoForm = (): RandomSpanForm => ({
  start: 12,
  end: 17,
  minGapS: 0.1,
  maxGapS: 1,
  minPos: 0,
  maxPos: 100,
  minMove: 10,
  maxMove: null,
  speed: 0,
  acceleration: 0,
});

const meta = {
  title: 'Components/Modals/Scripter/RandomSpanFields',
  component: AstrosRandomSpanFields,
  parameters: {
    layout: 'centered',
  },
  render: (args) => ({
    components: { AstrosRandomSpanFields },
    setup() {
      const form = ref({ ...args.form });
      return { args, form };
    },
    template:
      '<div class="w-96"><AstrosRandomSpanFields v-model:form="form" :kind="args.kind" :errors="args.errors" :hint="args.hint" /></div>',
  }),
  args: {
    kind: 'servo',
    form: servoForm(),
    errors: [],
    hint: { min: 5, max: 50, lengthS: 5, slow: false },
  },
  tags: ['autodocs'],
} satisfies Meta<typeof AstrosRandomSpanFields>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Servo: Story = {};

// An error under a field (Max time) and under two rows (position, speed
// and acceleration).
export const ServoWithErrors: Story = {
  args: {
    form: { ...servoForm(), maxGapS: 6, minPos: 80, maxPos: 20, speed: 300 },
    errors: [
      SpanFieldError.MaxGapLongerThanSpan,
      SpanFieldError.PositionRangeInvalid,
      SpanFieldError.MotionOutOfRange,
    ],
    hint: null,
  },
};

export const Gpio: Story = {
  args: {
    kind: 'gpio',
    form: { ...servoForm(), minGapS: 0.02 },
    hint: { min: 5, max: 250, lengthS: 5, slow: false },
  },
};
