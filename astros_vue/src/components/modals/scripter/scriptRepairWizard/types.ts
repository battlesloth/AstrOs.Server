import type { ChannelDetails, ScriptChannel } from '@/models';

export interface ScriptRepairWizardProps {
  scriptName: string;
  // the store's brokenChannels: one step each, in this order
  channels: ScriptChannel[];
  // the store's repairTargets: what a channel can be reassigned to, less the
  // targets excluded (the wizard passes those picked on its other steps)
  targetsFor: (scriptChannelId: string, exclude: readonly string[]) => ChannelDetails[];
}

// A step's recorded choice. A reassign keeps its target's details for the
// summary; `apply` sends only the target's id (RepairChoice).
export type StepChoice = { action: 'reassign'; target: ChannelDetails } | { action: 'remove' };
