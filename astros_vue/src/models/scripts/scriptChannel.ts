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
  // Live where it can be read, otherwise as last saved. On save the API writes
  // the live label, or keeps the stored one where the live one can't be read;
  // it ignores this copy.
  label: ScriptChannelLabel | null;
}
