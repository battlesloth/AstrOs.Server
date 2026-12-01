// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ConfigSyncSkipReason } from '@/enums/configSyncSkipReason';

// The API module can't be imported here (its `src/...` specifiers don't
// resolve in this project), so its enum is read from the source text. A code
// added on one side only would reach the other as an unknown reason.
const apiSource = readFileSync(
  fileURLToPath(new URL('../../../../astros_api/src/serial/config_sync_gate.ts', import.meta.url)),
  'utf8',
);

function apiEnumValues(): string[] {
  const body = apiSource.match(/export enum ConfigSyncSkipReason \{([^}]*)\}/);
  if (!body) throw new Error("ConfigSyncSkipReason not found in the API's config_sync_gate.ts");
  return [...(body[1] ?? '').matchAll(/=\s*'([^']+)'/g)].map((m) => m[1] ?? '');
}

describe('enums/configSyncSkipReason', () => {
  it("matches the API's codes", () => {
    const api = apiEnumValues();

    expect(api).toEqual(['firmware_below_minimum', 'firmware_version_unknown']);
    expect(Object.values(ConfigSyncSkipReason).sort()).toEqual([...api].sort());
  });
});
