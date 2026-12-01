import { describe, it, expect } from 'vitest';
import { defineComponent, h, ref, type Ref } from 'vue';
import { mount } from '@vue/test-utils';
import { provideInvalidFields, reportInvalidField } from '@/composables/useInvalidFields';

// A page that provides the registry, with fields that report into it.
function mountPage(fields: Ref<boolean>[]) {
  let registry!: ReturnType<typeof provideInvalidFields>;
  const shown = ref(fields.map(() => true));
  const Field = defineComponent({
    props: { index: { type: Number, required: true } },
    setup(props) {
      reportInvalidField(fields[props.index]!);
      return () => null;
    },
  });
  const wrapper = mount(
    defineComponent({
      setup() {
        registry = provideInvalidFields();
        return () =>
          h(
            'div',
            fields.map((_f, i) => (shown.value[i] ? h(Field, { index: i, key: i }) : null)),
          );
      },
    }),
  );
  return { wrapper, registry: () => registry, shown };
}

describe('useInvalidFields', () => {
  it('counts the fields that report an error, as they change', () => {
    const a = ref(false);
    const b = ref(true);
    const { registry } = mountPage([a, b]);

    expect(registry().count).toBe(1);
    a.value = true;
    expect(registry().count).toBe(2);
    b.value = false;
    a.value = false;
    expect(registry().count).toBe(0);
  });

  it('forgets a field that is removed while it shows an error', async () => {
    const { registry, shown, wrapper } = mountPage([ref(true), ref(false)]);

    shown.value = [false, true];
    await wrapper.vm.$nextTick();

    expect(registry().count).toBe(0);
  });

  it('does nothing for a field outside any page that provides it', () => {
    const Lone = defineComponent({
      setup() {
        reportInvalidField(ref(true));
        return () => null;
      },
    });

    expect(() => mount(Lone)).not.toThrow();
  });
});
