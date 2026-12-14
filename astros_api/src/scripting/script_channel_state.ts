import {
  BaseChannel,
  GpioChannel,
  MaestroChannel,
  MissingChannel,
  ScriptChannelState,
  ScriptChannelType,
} from 'src/models/index.js';

/**
 * A script channel's state, from its script channel type and its channel as
 * stored now: undefined when the channel can't be read (its row is gone, or
 * its type is unknown), otherwise the instance a channel reader returns. A
 * loaded ScriptChannel's moduleChannel may be passed too: where the load
 * couldn't read the channel it holds a MissingChannel. The rules test the
 * channel's class, so a plain object (a request's JSON) is always Ok. The
 * first rule that matches wins:
 * 1. no channel, or the MissingChannel placeholder → Missing;
 * 2. a Maestro channel whose servo/digital setting disagrees with the script
 *    channel's type (SERVO means servo, GPIO means digital) → TypeChanged,
 *    even when it is also disabled: re-enabling it wouldn't fix the script;
 * 3. a GPIO or Maestro channel turned off → Disabled;
 * 4. anything else → Ok. A UART or I2C channel is never Disabled.
 */
export function scriptChannelState(
  channelType: ScriptChannelType,
  moduleChannel: BaseChannel | undefined,
): ScriptChannelState {
  if (moduleChannel === undefined || moduleChannel instanceof MissingChannel) {
    return ScriptChannelState.Missing;
  }
  if (
    moduleChannel instanceof MaestroChannel &&
    servoSettingDisagrees(channelType, moduleChannel)
  ) {
    return ScriptChannelState.TypeChanged;
  }
  if (
    (moduleChannel instanceof GpioChannel || moduleChannel instanceof MaestroChannel) &&
    !moduleChannel.enabled
  ) {
    return ScriptChannelState.Disabled;
  }
  return ScriptChannelState.Ok;
}

// Only SERVO and GPIO name a servo/digital setting; a Maestro channel under
// any other script channel type has nothing to disagree with.
function servoSettingDisagrees(channelType: ScriptChannelType, channel: MaestroChannel): boolean {
  switch (channelType) {
    case ScriptChannelType.SERVO:
      return !channel.isServo;
    case ScriptChannelType.GPIO:
      return channel.isServo;
    default:
      return false;
  }
}
