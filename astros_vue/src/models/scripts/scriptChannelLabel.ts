import type { Location } from '@/enums';

// What a script channel's channel is called, sent with the script so the
// repair wizard can still name a channel after its module is deleted. Mirrors
// the API's ScriptChannelLabel (models/scripts/script_channel_label.ts).
export interface ScriptChannelLabel {
  // the name the scripter shows for the channel: a GPIO or Maestro channel's
  // own name, otherwise its module's
  channelName: string;
  // null when the location's name is none of body, core and dome
  locationName: Location.BODY | Location.CORE | Location.DOME | null;
  // the UART or I2C module's name; null for a GPIO channel
  moduleName: string | null;
}
