import { useI18n } from 'vue-i18n';
import { useToast } from '@/composables/useToast';
import { skippedControllerMessage } from '@/utils/firmwareRefusal';
import type { SkippedController } from '@/models';

// Each warning names a controller and says what to do, and runs to ~90
// characters: longer than the 3 s default.
const FIRMWARE_REFUSAL_WARNING_MS = 10_000;

// Warns once per controller that config sync left out (T-014), or that a run
// or command was refused for (T-040), in the Sync toast's words. Call from
// setup. A page whose toasts cover a control it may need at once passes a
// shorter `durationMs`.
export function useFirmwareRefusal(durationMs: number = FIRMWARE_REFUSAL_WARNING_MS) {
  const { t } = useI18n();
  const { warning } = useToast();

  return (controllers: readonly SkippedController[]) => {
    for (const skip of controllers) {
      warning(skippedControllerMessage(t, skip), durationMs);
    }
  };
}
