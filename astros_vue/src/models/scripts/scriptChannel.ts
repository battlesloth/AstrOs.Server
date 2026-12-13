import type { ScriptChannelType } from '@/enums/scripts/scriptChannelType';
import type { ScriptChannelState } from '@/enums/scripts/scriptChannelState';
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
  // the placeholder (empty ids, ModuleType none, not enabled) when
  // channelState is Missing: classify a channel by channelState, never by this
  moduleChannel: ModuleChannelType;
  maxDuration: number;

  events: Record<string, ScriptEvent>;
  // Live where it can be read, otherwise as last saved. On save the API writes
  // the live label, or keeps the stored one where the live one can't be read;
  // it ignores this copy.
  label: ScriptChannelLabel | null;
  // Worked out by the API on every load from the channel as stored now; the
  // browser sets it ok on an add or a repair (a swap touches only ok lanes).
  // A save ignores it.
  channelState: ScriptChannelState;
}
