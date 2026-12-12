import { ScriptChannelType } from 'src/models/enums.js';
import { ModuleChannelType } from 'src/models/control_module/base_channel.js';
import { ScriptEvent } from './script_event.js';
import { ScriptChannelLabel } from './script_channel_label.js';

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
  // Live where the channel exists, otherwise as saved (T-033). A save reads it
  // from the module tables and ignores the request's.
  label: ScriptChannelLabel | null;
}
