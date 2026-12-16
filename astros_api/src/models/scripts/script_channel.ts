import { ScriptChannelType } from 'src/models/enums.js';
import { ModuleChannelType } from 'src/models/control_module/base_channel.js';
import { ScriptEvent } from './script_event.js';
import { ScriptChannelLabel } from './script_channel_label.js';
import { ScriptChannelState } from './script_channel_state.js';

export interface ScriptChannel {
  id: string;
  scriptId: string;
  channelType: ScriptChannelType;
  parentModuleId: string;
  moduleChannelId: string;
  moduleChannelType: string;
  // On a loaded script, a MissingChannel (empty ids, ModuleType none, not
  // enabled) when channelState is Missing, which scriptChannelState also reads
  // as Missing; in a save request it is plain JSON, which reads as Ok.
  // Classify a channel by channelState, which already holds the answer.
  moduleChannel: ModuleChannelType;
  maxDuration: number;
  events: Record<string, ScriptEvent>;
  // Live where it can be read, otherwise as last saved (T-033). A save writes
  // the live label, or keeps the stored one where the live one can't be read;
  // it ignores the request's.
  label: ScriptChannelLabel | null;
  // Worked out on every load by scriptChannelState (T-034) from the channel as
  // stored now. Never stored: a save ignores the request's.
  channelState: ScriptChannelState;
}
