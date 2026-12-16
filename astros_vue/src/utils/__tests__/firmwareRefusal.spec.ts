import { describe, it, expect } from 'vitest';
import { createI18n } from 'vue-i18n';
import enUS from '@/locales/enUS.json';
import { firmwareRefusedControllers, skippedControllerMessage } from '@/utils/firmwareRefusal';
import type { SkippedController } from '@/models';

const { t } = createI18n({ legacy: false, locale: 'en-US', messages: { 'en-US': enUS } }).global;

// What apiService rethrows for a non-2xx answer.
function axiosError(status: number, data?: unknown) {
  return Object.assign(new Error(`Request failed with status code ${status}`), {
    isAxiosError: true,
    response: { status, data },
  });
}

// Reasons are written out, not read from the enum: they are wire codes.
const domeBelow = {
  location: 'dome',
  controllerName: 'Ashoka',
  reason: 'firmware_below_minimum',
  firmwareVersion: '1.2.2',
  minimum: '1.3.0',
};
const bodyBelow = {
  location: 'body',
  controllerName: 'master',
  reason: 'firmware_below_minimum',
  firmwareVersion: '1.2.0',
  minimum: '1.3.0',
};

// T-040's 409 body (astros_api models/networking/firmware_gate_responses.ts).
function refusal(refused: unknown) {
  return axiosError(409, {
    error: 'firmware_below_minimum',
    message: 'Controller firmware is below the minimum 1.3.0: dome (Ashoka, 1.2.2)',
    refused,
  });
}

describe('firmwareRefusedControllers', () => {
  it('returns the refused controllers of a firmware refusal', () => {
    expect(firmwareRefusedControllers(refusal([domeBelow, bodyBelow]))).toEqual([
      domeBelow,
      bodyBelow,
    ]);
  });

  // runPlaylist answers a cyclic playlist with a 409 too.
  it('returns none for a 409 with another error code', () => {
    const cycle = axiosError(409, {
      error: 'playlist_cycle',
      message: 'cycle',
      refused: [domeBelow],
    });
    expect(firmwareRefusedControllers(cycle)).toEqual([]);
  });

  it.each([422, 500, 503])('returns none for a %i carrying the same body', (status) => {
    const error = axiosError(status, { error: 'firmware_below_minimum', refused: [domeBelow] });
    expect(firmwareRefusedControllers(error)).toEqual([]);
  });

  it('returns none for an error that is not an HTTP reply', () => {
    expect(firmwareRefusedControllers(new Error('Network Error'))).toEqual([]);
    expect(firmwareRefusedControllers('boom')).toEqual([]);
    expect(firmwareRefusedControllers(undefined)).toEqual([]);
  });

  it('returns none when the body is not an object', () => {
    expect(firmwareRefusedControllers(axiosError(409, '<html>Conflict</html>'))).toEqual([]);
    expect(firmwareRefusedControllers(axiosError(409))).toEqual([]);
  });

  it('returns none when refused is missing or not a list', () => {
    expect(firmwareRefusedControllers(refusal(undefined))).toEqual([]);
    expect(firmwareRefusedControllers(refusal(domeBelow))).toEqual([]);
  });

  it('skips entries that are not objects', () => {
    expect(firmwareRefusedControllers(refusal([null, 'dome', 3, domeBelow]))).toEqual([domeBelow]);
  });
});

describe('skippedControllerMessage', () => {
  it('names a padawan by its controller name', () => {
    expect(skippedControllerMessage(t, domeBelow as SkippedController)).toBe(
      'Ashoka: firmware 1.2.2 is older than 1.3.0, update its firmware first',
    );
  });

  // Body's seeded controller is named 'master'; the pages call it by its role.
  it('names the master by its role', () => {
    expect(skippedControllerMessage(t, bodyBelow as SkippedController)).toBe(
      'Master Controller: firmware 1.2.0 is older than 1.3.0, update its firmware first',
    );
  });

  it('words an unknown version as the sync does', () => {
    const unknown = {
      location: 'core',
      controllerName: 'Kenobi',
      reason: 'firmware_version_unknown',
      minimum: '1.3.0',
    } as SkippedController;
    expect(skippedControllerMessage(t, unknown)).toBe(
      "Kenobi hasn't reported its firmware version. Check that it's connected, then try again.",
    );
  });

  // A reason from a newer server still warns, with the closest text.
  it('words an unrecognised reason as an unknown version', () => {
    const newer = { ...domeBelow, reason: 'firmware_too_new' } as unknown as SkippedController;
    expect(skippedControllerMessage(t, newer)).toBe(
      "Ashoka hasn't reported its firmware version. Check that it's connected, then try again.",
    );
  });
});
