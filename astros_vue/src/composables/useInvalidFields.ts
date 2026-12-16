import {
  inject,
  onBeforeUnmount,
  provide,
  reactive,
  useId,
  watch,
  type InjectionKey,
  type Ref,
} from 'vue';

// Fields on a page that are showing an error the page must not save past
// (Jeff, 2026-12-01: Save is blocked while a release time is out of range).
// The page provides the registry; each field reports into it.
export interface InvalidFields {
  // how many fields show an error now
  readonly count: number;
}

const KEY: InjectionKey<{ set(id: string, invalid: boolean): void }> = Symbol('invalidFields');

export function provideInvalidFields(): InvalidFields {
  const invalid = reactive(new Set<string>());
  provide(KEY, {
    set(id, isInvalid) {
      if (isInvalid) invalid.add(id);
      else invalid.delete(id);
    },
  });
  return {
    get count() {
      return invalid.size;
    },
  };
}

/**
 * Reports a field's error state to the page that provides the registry, if
 * any. Synchronous, so a commit on blur is counted before the click on Save
 * that caused the blur.
 */
export function reportInvalidField(invalid: Ref<boolean>): void {
  const registry = inject(KEY, null);
  if (!registry) return;
  const id = useId();
  watch(invalid, (isInvalid) => registry.set(id, isInvalid), { immediate: true, flush: 'sync' });
  onBeforeUnmount(() => registry.set(id, false));
}
