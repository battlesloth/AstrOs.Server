import { ModuleSubType, ModuleType } from 'src/models/enums.js';
import { GpioChannel } from './gpio/gpio_channel.js';
import { I2cChannel } from './i2c/i2c_channel.js';
import { PwmChannel } from './i2c/sub_modules/pca9685/pwm_channel.js';
import { KangarooX2Channel } from './uart/sub_modules/kangarooX2/kangaroo_x2_channel.js';
import { MaestroChannel } from './uart/sub_modules/maestro/maestro_channel.js';
import { UartChannel } from './uart/uart_channel.js';

export type ModuleChannelType =
  | BaseChannel
  | GpioChannel
  | I2cChannel
  | PwmChannel
  | UartChannel
  | KangarooX2Channel
  | MaestroChannel;

export class BaseChannel {
  id: string;
  parentId: string;
  channelName: string;
  enabled: boolean;

  moduleType: ModuleType;
  moduleSubType: ModuleSubType;

  constructor(
    id: string,
    parentId: string,
    channelName: string,
    moduleType: ModuleType,
    moduleSubType: ModuleSubType,
    enabled: boolean,
  ) {
    if (channelName === null) {
      this.channelName = 'unnamed';
    } else {
      this.channelName = channelName;
    }
    this.id = id;
    this.parentId = parentId;
    this.moduleType = moduleType;
    this.moduleSubType = moduleSubType;
    this.enabled = enabled;
  }
}

// The moduleChannel of a loaded script channel whose channel couldn't be read
// (its row is gone, or its type is one the server doesn't load):
// scriptChannelState reads it as Missing. It adds no field, so it serializes
// exactly as a BaseChannel; Vue tells a missing lane by channelState (and the
// placeholder's id ''). Build a new
// one for each lane: BaseChannel is mutable.
export class MissingChannel extends BaseChannel {
  constructor() {
    super('', '', '', ModuleType.none, ModuleSubType.none, false);
  }
}
