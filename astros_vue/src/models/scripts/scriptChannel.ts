import type { ScriptChannelType } from '@/enums/scripts/scriptChannelType';
import type { ModuleChannelType } from '../controllers/moduleChannels';
import type { ScriptEvent } from './scriptEvent';
import type { ScriptChannelLabel } from './scriptChannelLabel';

export interface ScriptChannel {
  id: string;
  scriptId: string;
  channelType: ScriptChannelType;
  parentModuleId: string;
  moduleChannelId: string;
  moduleChannelType: string;
  moduleChannel: ModuleChannelType;
  maxDuration: number;

  events: Record<string, ScriptEvent>;
  // Live where the channel exists, otherwise as saved. On save the API reads
  // it from the module tables and ignores this copy.
  label: ScriptChannelLabel | null;
}
