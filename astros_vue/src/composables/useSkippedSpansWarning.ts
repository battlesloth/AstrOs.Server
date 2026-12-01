import { useI18n } from 'vue-i18n';
import { useToast } from '@/composables/useToast';
import { SpanSkipReason } from '@/enums/spanSkipReason';
import type { SkippedSpan } from '@/models';

// The warnings are the only sign that a span won't play, so they stay up
// longer than the 3 s default.
const SKIPPED_SPANS_WARNING_MS = 10_000;

// Warns after an upload when the server sent random spans as no-ops (T-010):
// one warning for spans with no usable channel, fixed on the Modules page, and
// one for the rest, fixed in the script (barring a converter bug behind
// SPAN_CONVERSION_ERROR). A code from a newer server counts with the rest.
// Call from setup.
export function useSkippedSpansWarning() {
  const { t } = useI18n();
  const { warning } = useToast();

  return (skipped: readonly SkippedSpan[]) => {
    const channel = skipped.filter((s) => s.reason === SpanSkipReason.ChannelNotFound).length;
    const script = skipped.length - channel;

    if (script > 0) {
      warning(t('scripts_view.upload_skipped_spans', { count: script }), SKIPPED_SPANS_WARNING_MS);
    }
    if (channel > 0) {
      warning(
        t('scripts_view.upload_skipped_spans_channel', { count: channel }),
        SKIPPED_SPANS_WARNING_MS,
      );
    }
  };
}
