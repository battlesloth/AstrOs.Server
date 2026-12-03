import { describe, it, expect } from 'vitest';
import { ref } from 'vue';
import { useRandomSpanForm } from '../useRandomSpanForm';
import type { NumberInput } from '@/components/modals/scripter/randomSpanFields/types';
import type { TimedEvent } from '@/utils/spanRules';

// The dialogs' specs cover the form through the UI. This covers what the UI
// can't reach: a disabled Random radio fires no change, so only a direct call
// can show chooseRandom refusing when the radio would be disabled.

describe('useRandomSpanForm — switching back to Random', () => {
  it("can't switch back while there's no room, even with the time unchanged", () => {
    const events: TimedEvent[] = [{ id: 'p-27', time: 27, endTime: null }];
    // A ref, as the dialogs' time field is: the form's computeds track it.
    const singleTime = ref<NumberInput>(21);
    const form = useRandomSpanForm({
      kind: 'servo',
      events: () => events,
      eventId: () => 'span-1',
      singleTime: () => singleTime.value,
    });

    expect(form.chooseRandom()).toBe(true);
    form.form.value.start = 27; // on the point at 27 s
    singleTime.value = form.chooseSingle();
    expect(singleTime.value).toBe(27);

    expect(form.randomUnavailable.value).toBe(true);
    expect(form.chooseRandom()).toBe(false);
    expect(form.isRandom.value).toBe(false);
  });
});
