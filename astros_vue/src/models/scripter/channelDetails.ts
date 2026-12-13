import type { ScriptChannelType } from '@/enums/scripts/scriptChannelType';

export interface ChannelDetails {
  id: string;
  name: string;
  locationId: string;
  // the name of the location locationId names, as LocationDetails.name has it
  // ('' if that location isn't listed, which one load can't produce); the
  // repair wizard shows it, the Add and Swap dialogs don't
  locationName: string;
  available: boolean;
  scriptChannelType: ScriptChannelType;
}
