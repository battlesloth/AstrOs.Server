import { Location } from '../enums/modules/Location';
import { ModuleType } from '../enums/modules/ModuleType';
import { ModuleSubType } from '../enums/modules/ModuleSubType';

export interface AddModuleEvent {
  locationId: Location;
  moduleType: ModuleType;
  moduleSubType?: ModuleSubType;
}

export interface RemoveModuleEvent {
  locationId: Location;
  id: string;
  moduleType: ModuleType;
}

export interface ServoTestEvent {
  // The controller, filled in by AstrosEspModule. `location` is the
  // Location name ('body' | 'core' | 'dome'), which the status messages
  // report each controller's firmware by.
  controllerAddress?: string;
  controllerName?: string;
  location?: Location;
  moduleSubType: ModuleSubType;
  moduleIdx: number;
  channelNumber: number;
  homePosition: number;
}

export interface AddressChangeEvent {
  old: number;
  new: number;
}
