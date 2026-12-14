import type { DeploymentStatus } from './deploymentStatus';
import type { ScriptChannel } from './scriptChannel';
import type { Location } from '@/enums';

export interface Script {
  id: string;
  scriptName: string;
  description: string;
  lastSaved: Date;
  durationDS: number;
  playlistCount: number;

  deploymentStatus: Partial<Record<Location, DeploymentStatus>>;

  scriptChannels: Array<ScriptChannel>;

  // Set by the API on every load (T-038): a channel's channelState isn't ok,
  // the rule that opens the repair wizard. A snapshot from the load: the
  // scripter reads channelState, and a save ignores this. Missing reads as
  // false (Run enabled); the API and the UI ship together, so it isn't.
  needsRepair: boolean;
}
