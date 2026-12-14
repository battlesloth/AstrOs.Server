import type { SpanSkipReason } from '@/enums/spanSkipReason';

// A random span the server sent as a no-op, from the `skipped` list of
// GET api/scripts/upload. Mirrors astros_api's `SkippedSpan`
// (scripting/span_skip_reason.ts). composables/useSkippedSpansWarning groups
// the list by `reason`; a code from a newer server gets the general text.
export interface SkippedSpan {
  eventId: string;
  // the script channel's id, not its module channel's
  scriptChannelId: string;
  reason: SpanSkipReason;
}
