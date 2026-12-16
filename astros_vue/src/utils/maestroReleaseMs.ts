import { RELEASE_MS_DEFAULT, RELEASE_MS_MAX, RELEASE_MS_MIN } from '@/constants/maestro';
import { Location, ModuleSubType, ReleaseMsProblem } from '@/enums';
import type {
  LocationCollection,
  MaestroBoard,
  MaestroChannel,
  MaestroModule,
  UartModule,
} from '@/models';

// The refused save's envelope, as `PUT /api/locations/` answers it
// (locations_controller.ts) and each entry's fields (`ReleaseMsProblemEntry`
// in the API's release_ms.ts). Pinned against the API source by
// utils/__tests__/maestroReleaseMs.contract.spec.ts.
export const INVALID_RELEASE_MS_MESSAGE = 'invalid_release_ms';
export const RELEASE_MS_ENTRY_FIELDS = [
  'code',
  'location',
  'moduleIndex',
  'boardIndex',
  'channelIndex',
] as const;

// The locations the Modules page holds, or sent in a save. The store's refs
// start as null.
export type ReleaseMsLocations = {
  [K in keyof LocationCollection]?: LocationCollection[K] | null;
};

// A Maestro channel, named for a message.
export interface ReleaseMsChannel {
  location: Location;
  moduleName: string;
  channelNumber: number;
  channelName: string;
}

// One entry of a refused save. `code` is null for a code this page doesn't
// know (a newer server). `location` is null for a location name this page
// doesn't know; `channel` is null then too, and when the entry's positions
// don't index a Maestro channel in what was sent.
export interface RefusedReleaseMs {
  code: ReleaseMsProblem | null;
  location: Location | null;
  channel: ReleaseMsChannel | null;
}

const PROBLEM_CODES = new Set<unknown>(Object.values(ReleaseMsProblem));

function isReleaseMsProblem(value: unknown): value is ReleaseMsProblem {
  return PROBLEM_CODES.has(value);
}

const LOCATION_KEYS = [
  [Location.BODY, 'bodyModule'],
  [Location.CORE, 'coreModule'],
  [Location.DOME, 'domeModule'],
] as const;

/**
 * Mirror of the API's `releaseMsProblem` (release_ms.ts): null when the
 * server accepts the value.
 */
export function releaseMsProblem(value: unknown): ReleaseMsProblem | null {
  if (!Number.isInteger(value)) return ReleaseMsProblem.NotInteger;
  const ms = value as number;
  return ms < RELEASE_MS_MIN || ms > RELEASE_MS_MAX ? ReleaseMsProblem.OutOfRange : null;
}

/**
 * Seconds as typed into the form → whole ms (`Math.round(seconds × 1000)`),
 * or null when the text isn't a finite number. The range is not checked here.
 */
export function secondsTextToMs(text: string): number | null {
  if (text.trim() === '') return null;
  const seconds = Number(text);
  return Number.isFinite(seconds) ? Math.round(seconds * 1000) : null;
}

/** Whole ms → seconds with one decimal, as the form shows them. */
export function msToSecondsText(ms: number): string {
  return (ms / 1000).toFixed(1);
}

/**
 * Sets every Maestro channel whose `releaseMs` the server would refuse to
 * RELEASE_MS_DEFAULT, in place, and names each one, body first. Covers
 * channels whose field is hidden (digital, disabled, past the channel count),
 * which would otherwise make every save answer 400 with no way to fix them
 * from the page. An absent value is left alone: the server stores its default
 * for it.
 */
export function resetInvalidReleaseMs(locations: ReleaseMsLocations): ReleaseMsChannel[] {
  const resets: ReleaseMsChannel[] = [];

  for (const [location, key] of LOCATION_KEYS) {
    for (const module of locations[key]?.uartModules ?? []) {
      for (const board of maestroBoards(module)) {
        for (const channel of board?.channels ?? []) {
          if (!channel) continue;
          if (channel.releaseMs === undefined || releaseMsProblem(channel.releaseMs) === null) {
            continue;
          }
          channel.releaseMs = RELEASE_MS_DEFAULT;
          resets.push(nameChannel(location, module.name, channel));
        }
      }
    }
  }

  return resets;
}

/**
 * Reads a refused save's reply (`400 { message: 'invalid_release_ms',
 * problems }`, T-013) and finds each problem's channel by its positions in
 * `sent`: the location, then indexes into its `uartModules`, the module's
 * boards and the board's channels. Null when the reply isn't that refusal;
 * an empty list when it is but holds no entry this page can read (no
 * `problems` list, or only entries that aren't objects, which are skipped).
 * An entry it can't fully name (an unknown code, location or position) is
 * kept, with a console warning.
 */
export function refusedReleaseMs(
  sent: ReleaseMsLocations,
  reply: unknown,
): RefusedReleaseMs[] | null {
  const body = asRecord(reply);
  if (body?.message !== INVALID_RELEASE_MS_MESSAGE) return null;
  if (!Array.isArray(body.problems)) return [];

  const refused: RefusedReleaseMs[] = [];
  for (const entry of body.problems) {
    // Read only through the pinned field names, so a renamed field fails to compile here.
    const problem: RefusalEntry | undefined = asRecord(entry);
    if (!problem) continue;

    const known = LOCATION_KEYS.find(([location]) => location === problem.location);
    const refusal: RefusedReleaseMs = {
      code: isReleaseMsProblem(problem.code) ? problem.code : null,
      location: known ? known[0] : null,
      channel: known ? findChannel(known[0], sent[known[1]], problem) : null,
    };
    if (refusal.code === null || refusal.channel === null) {
      console.warn('Refused release time the page cannot fully name:', problem);
    }
    refused.push(refusal);
  }
  return refused;
}

// A Maestro module's boards; none for another module, or for one missing them.
function maestroBoards(module: UartModule | undefined): MaestroBoard[] {
  if (module?.moduleSubType !== ModuleSubType.MAESTRO) return [];
  return (module.subModule as MaestroModule | null)?.boards ?? [];
}

type RefusalEntry = Partial<Record<(typeof RELEASE_MS_ENTRY_FIELDS)[number], unknown>>;

function findChannel(
  location: Location,
  sentLocation: ReleaseMsLocations[keyof ReleaseMsLocations],
  problem: RefusalEntry,
): ReleaseMsChannel | null {
  const module = sentLocation?.uartModules?.[index(problem.moduleIndex)];
  const board = maestroBoards(module)[index(problem.boardIndex)];
  const channel = board?.channels?.[index(problem.channelIndex)];
  return module && channel ? nameChannel(location, module.name, channel) : null;
}

// A non-number index reads as -1, which indexes nothing.
function index(value: unknown): number {
  return typeof value === 'number' ? value : -1;
}

function nameChannel(
  location: Location,
  moduleName: string,
  channel: MaestroChannel,
): ReleaseMsChannel {
  return {
    location,
    moduleName,
    channelNumber: channel.channelNumber,
    channelName: channel.channelName,
  };
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : undefined;
}
