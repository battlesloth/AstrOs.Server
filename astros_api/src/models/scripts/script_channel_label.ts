import { LocationName } from '../constants.js';

// What a script channel's channel is called, saved with the script so the
// scripter's repair wizard can still name the channel after its module is
// deleted (.docs/specs/20261202-1059-scripter-repair-wizard-design.md).
export interface ScriptChannelLabel {
  // the name the scripter shows for the channel: a GPIO or Maestro channel's
  // own name, otherwise its module's
  channelName: string;
  // null when the location's name is none of body, core and dome
  locationName: LocationName | null;
  // the UART or I2C module's name; null for a GPIO channel
  moduleName: string | null;
}
