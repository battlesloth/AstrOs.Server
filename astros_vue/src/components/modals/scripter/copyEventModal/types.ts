import type { CopyTarget } from '@/models';

export interface CopyEventModalProps {
  // the event being copied: its channel's name, and its times in seconds
  // (endTime null: a point)
  channelName: string;
  time: number;
  endTime: number | null;
  // the store's copyTargets: one row each, in this order
  targets: CopyTarget[];
}
