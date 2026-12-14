import type { ScriptChannelType } from '@/enums/scripts/scriptChannelType';

export interface ChannelDetails {
  id: string;
  name: string;
  locationId: string;
  // the name of the location locationId names, as LocationDetails.name has it:
  // the untranslated Location key ('body'). '' if that location isn't listed,
  // never in practice: each channel's location is loaded with it.
  locationName: string;
  available: boolean;
  scriptChannelType: ScriptChannelType;
}
