import type { TimedEvent } from '@/utils/spanRules';

// A lane the scripter can offer for a copy of an event (T-049), from the
// store's copyTargets.
export interface CopyTarget {
  // the script channel's id
  channelId: string;
  // the channel's name, in full (the timeline's list cuts a long one)
  name: string;
  // '' when the scripter's lists don't hold the channel
  locationName: string;
  // what stops the copy from landing there; null when it fits
  conflict: TimedEvent | null;
}
