import { onScopeDispose, readonly, ref, type Ref } from 'vue';
import { isMobileClient } from '@/utils/isMobileClient';

/**
 * Whether to offer the mobile view (`isMobileClient()`), kept current as the
 * window resizes, so a window dragged across 768 px shows or hides the offer
 * without a reload. The listener goes when the caller's scope does (its
 * component's unmount), so call it from a component's setup or an
 * `effectScope`: outside one, the listener is never removed.
 */
export function useMobileClient(): Readonly<Ref<boolean>> {
  const mobile = ref(isMobileClient());

  function update() {
    mobile.value = isMobileClient();
  }

  window.addEventListener('resize', update);
  onScopeDispose(() => {
    window.removeEventListener('resize', update);
  });

  return readonly(mobile);
}
