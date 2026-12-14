// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ScriptChannelState } from '@/enums/scripts/scriptChannelState';

// Read from the API source text, as scriptUploadProblem.spec.ts does, so the
// Vue project never imports API files. A state the API adds without Vue would
// reach the scripter as a code it can't name (applyScript and brokenChannels
// set aside every channel that isn't ok).
const apiSource = readFileSync(
  fileURLToPath(
    new URL('../../../../astros_api/src/models/scripts/script_channel_state.ts', import.meta.url),
  ),
  'utf8',
);

function apiEnumEntries(): [string, string][] {
  const body = apiSource.match(/export enum ScriptChannelState \{([^}]*)\}/);
  if (!body) throw new Error("ScriptChannelState not found in the API's script_channel_state.ts");
  return [...(body[1] ?? '').matchAll(/(\w+)\s*=\s*'([^']+)'/g)].map((m) => [
    m[1] ?? '',
    m[2] ?? '',
  ]);
}

describe('enums/scripts/scriptChannelState', () => {
  it("matches the API's states, name for name", () => {
    const api = apiEnumEntries();

    expect(api).toEqual([
      ['Ok', 'ok'],
      ['Disabled', 'disabled'],
      ['Missing', 'missing'],
      ['TypeChanged', 'typeChanged'],
    ]);
    expect(Object.entries(ScriptChannelState)).toEqual(api);
  });
});
