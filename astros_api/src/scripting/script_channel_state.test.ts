import { describe, expect, it } from 'vitest';
import { scriptChannelState } from './script_channel_state.js';
import {
  BaseChannel,
  GpioChannel,
  I2cChannel,
  KangarooX2Channel,
  MaestroChannel,
  MissingChannel,
  ScriptChannelState,
  ScriptChannelType,
  UartChannel,
} from '../models/index.js';
import { ModuleSubType } from '../models/enums.js';

function maestro(isServo: boolean, enabled = true): MaestroChannel {
  return new MaestroChannel(
    'm-1',
    'board-1',
    'Right Pan',
    enabled,
    3,
    isServo,
    600,
    2400,
    1500,
    false,
    5000,
  );
}

function gpio(enabled: boolean): GpioChannel {
  return new GpioChannel('g-1', 'loc-1', 0, enabled, 'Holo Light', false);
}

describe('scriptChannelState', () => {
  describe('rule 1: a channel that could not be read is missing', () => {
    it.each([
      ['SERVO', ScriptChannelType.SERVO],
      ['GPIO', ScriptChannelType.GPIO],
      ['GENERIC_UART', ScriptChannelType.GENERIC_UART],
    ])('channel type %s', (_name, channelType) => {
      expect(scriptChannelState(channelType, undefined)).toBe(ScriptChannelState.Missing);
    });

    // The placeholder a load puts on a lane whose channel it couldn't read, so
    // a caller that judges the loaded lane gets the load's answer.
    it.each([
      ['SERVO', ScriptChannelType.SERVO],
      ['GPIO', ScriptChannelType.GPIO],
      ['KANGAROO', ScriptChannelType.KANGAROO],
      ['GENERIC_UART', ScriptChannelType.GENERIC_UART],
      ['GENERIC_I2C', ScriptChannelType.GENERIC_I2C],
    ])('the MissingChannel placeholder, channel type %s', (_name, channelType) => {
      expect(scriptChannelState(channelType, new MissingChannel())).toBe(
        ScriptChannelState.Missing,
      );
    });
  });

  describe('rule 2: a Maestro channel switched servo↔digital is type-changed', () => {
    it('a servo lane on a channel now digital', () => {
      expect(scriptChannelState(ScriptChannelType.SERVO, maestro(false))).toBe(
        ScriptChannelState.TypeChanged,
      );
    });

    it('a digital lane on a channel now servo', () => {
      expect(scriptChannelState(ScriptChannelType.GPIO, maestro(true))).toBe(
        ScriptChannelState.TypeChanged,
      );
    });

    // Re-enabling it wouldn't fix the script, so rule 2 comes before rule 3.
    it('a switched channel that is also disabled is type-changed, not disabled', () => {
      expect(scriptChannelState(ScriptChannelType.SERVO, maestro(false, false))).toBe(
        ScriptChannelState.TypeChanged,
      );
      expect(scriptChannelState(ScriptChannelType.GPIO, maestro(true, false))).toBe(
        ScriptChannelState.TypeChanged,
      );
    });

    // The contract maps only SERVO (servo) and GPIO (digital); a Maestro
    // channel under any other script channel type has no type to disagree
    // with, so only rule 3 can flag it.
    it('a Maestro channel under another script channel type is judged by enabled alone', () => {
      expect(scriptChannelState(ScriptChannelType.NONE, maestro(true))).toBe(ScriptChannelState.Ok);
      expect(scriptChannelState(ScriptChannelType.NONE, maestro(false))).toBe(
        ScriptChannelState.Ok,
      );
      expect(scriptChannelState(ScriptChannelType.NONE, maestro(true, false))).toBe(
        ScriptChannelState.Disabled,
      );
    });
  });

  describe('rule 3: a disabled GPIO or Maestro channel is disabled', () => {
    it('a disabled GPIO channel', () => {
      expect(scriptChannelState(ScriptChannelType.GPIO, gpio(false))).toBe(
        ScriptChannelState.Disabled,
      );
    });

    it('a disabled Maestro servo channel under a servo lane', () => {
      expect(scriptChannelState(ScriptChannelType.SERVO, maestro(true, false))).toBe(
        ScriptChannelState.Disabled,
      );
    });

    it('a disabled Maestro digital channel under a digital lane', () => {
      expect(scriptChannelState(ScriptChannelType.GPIO, maestro(false, false))).toBe(
        ScriptChannelState.Disabled,
      );
    });
  });

  describe('rule 4: anything else is ok', () => {
    it('an enabled GPIO channel', () => {
      expect(scriptChannelState(ScriptChannelType.GPIO, gpio(true))).toBe(ScriptChannelState.Ok);
    });

    it('an enabled Maestro channel matching its lane', () => {
      expect(scriptChannelState(ScriptChannelType.SERVO, maestro(true))).toBe(
        ScriptChannelState.Ok,
      );
      expect(scriptChannelState(ScriptChannelType.GPIO, maestro(false))).toBe(
        ScriptChannelState.Ok,
      );
    });

    // Only GPIO and Maestro channels can be turned off on the Modules page;
    // a UART or I2C channel's enabled flag never makes it disabled.
    it('a UART channel is never disabled', () => {
      const uart = new UartChannel('u-1', 'mod-1', 'Sound', ModuleSubType.genericSerial, false);
      expect(scriptChannelState(ScriptChannelType.GENERIC_UART, uart)).toBe(ScriptChannelState.Ok);
    });

    it('an I2C channel is never disabled', () => {
      const i2c = new I2cChannel('i-1', 'mod-2', 'Lights', false);
      expect(scriptChannelState(ScriptChannelType.GENERIC_I2C, i2c)).toBe(ScriptChannelState.Ok);
    });

    it('a Kangaroo channel is never disabled', () => {
      const kangaroo = new KangarooX2Channel('k-1', 'mod-3', 'Legs', 'Drive', 'Turn');
      kangaroo.enabled = false;
      expect(scriptChannelState(ScriptChannelType.KANGAROO, kangaroo)).toBe(ScriptChannelState.Ok);
    });

    // No reader returns one; only undefined and the placeholder mean missing.
    it('a plain BaseChannel is ok', () => {
      const base = new BaseChannel('', '', '', 0, ModuleSubType.none, false);
      expect(scriptChannelState(ScriptChannelType.NONE, base)).toBe(ScriptChannelState.Ok);
    });
  });
});
