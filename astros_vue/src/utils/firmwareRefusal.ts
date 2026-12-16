import { isAxiosError } from 'axios';
import { ConfigSyncSkipReason, Location } from '@/enums';
import type { SkippedController } from '@/models';

// The 409 error code of a run or command the server refused because a
// controller it would message reports firmware below the minimum (T-040,
// astros_api models/networking/firmware_gate_responses.ts).
const FIRMWARE_BELOW_MINIMUM_ERROR = 'firmware_below_minimum';

// `useI18n().t`, narrowed to the calls made here.
type Translate = (key: string, named?: Record<string, unknown>) => string;

/**
 * A refusal's controllers, never empty, so a caller's `if (result.refused)`
 * always has a controller to name.
 */
export type RefusedControllers = [SkippedController, ...SkippedController[]];

const isString = (value: unknown): value is string => typeof value === 'string';

// An entry `skippedControllerMessage` can word: a name, a location and a
// reason, plus the versions a below-minimum entry quotes. A reason it doesn't
// know is kept (worded as an unknown version), so a newer server still warns.
function isRefusedEntry(entry: unknown): entry is SkippedController {
  if (typeof entry !== 'object' || entry === null) return false;
  const { controllerName, location, reason, firmwareVersion, minimum } = entry as Record<
    string,
    unknown
  >;
  if (!isString(controllerName) || !isString(location) || !isString(reason)) return false;
  return (
    reason !== ConfigSyncSkipReason.FirmwareBelowMinimum ||
    (isString(firmwareVersion) && isString(minimum))
  );
}

/**
 * The controllers of a refused run or command (`409 { error:
 * 'firmware_below_minimum', refused }`, T-040), skipping entries the toast
 * couldn't word. Empty for any other failure, a playlist cycle's 409 included,
 * and for a refusal with no readable entry, which then counts as any other
 * failure.
 */
function firmwareRefusedControllers(error: unknown): SkippedController[] {
  if (!isAxiosError(error) || error.response?.status !== 409) return [];
  const body: unknown = error.response.data;
  if (typeof body !== 'object' || body === null) return [];
  const { error: code, refused } = body as Record<string, unknown>;
  if (code !== FIRMWARE_BELOW_MINIMUM_ERROR || !Array.isArray(refused)) return [];
  return refused.filter(isRefusedEntry);
}

/**
 * The `refused` field a store adds to a failed request's result: present only
 * for a firmware refusal with a readable entry, so any other failure's result
 * has no `refused` key.
 */
export function refusedField(error: unknown): { refused?: RefusedControllers } {
  const [first, ...rest] = firmwareRefusedControllers(error);
  return first === undefined ? {} : { refused: [first, ...rest] };
}

/**
 * What to tell the operator about a controller that config sync left out, or
 * that a run or command was refused for: the Sync toast's text in both cases.
 */
export function skippedControllerMessage(t: Translate, skip: SkippedController): string {
  // Body's seeded controller is named 'master'; the pages call it "Master Controller".
  const controller =
    skip.location === Location.BODY ? t('module_view.master') : skip.controllerName;
  switch (skip.reason) {
    case ConfigSyncSkipReason.FirmwareBelowMinimum:
      return t('module_view.sync_skipped_below_minimum', {
        controller,
        version: skip.firmwareVersion,
        minimum: skip.minimum,
      });
    case ConfigSyncSkipReason.FirmwareVersionUnknown:
      return t('module_view.sync_skipped_version_unknown', { controller });
    default:
      // A reason from a newer server: still warn, with the closest text.
      skip satisfies never;
      return t('module_view.sync_skipped_version_unknown', { controller });
  }
}
