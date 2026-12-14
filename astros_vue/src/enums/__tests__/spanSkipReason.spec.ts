// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SpanSkipReason } from '@/enums/spanSkipReason';

// Read from the API source text, as configSyncSkipReason.spec.ts does, so the
// Vue project never imports API files (an API module's `src/...` imports don't
// resolve here). A code added on one side only would get the general warning
// text.
const apiSource = readFileSync(
  fileURLToPath(
    new URL('../../../../astros_api/src/scripting/span_skip_reason.ts', import.meta.url),
  ),
  'utf8',
);

function apiEnumValues(): string[] {
  const body = apiSource.match(/export enum SpanSkipReason \{([^}]*)\}/);
  if (!body) throw new Error("SpanSkipReason not found in the API's span_skip_reason.ts");
  return [...(body[1] ?? '').matchAll(/=\s*'([^']+)'/g)].map((m) => m[1] ?? '');
}

describe('enums/spanSkipReason', () => {
  it("matches the API's codes", () => {
    const api = apiEnumValues();

    expect(api).toEqual([
      'SPAN_PAYLOAD_INVALID',
      'SPAN_CHANNEL_NOT_FOUND',
      'SPAN_PARAMETERS_INVALID',
      'SPAN_UNSUPPORTED_SUBTYPE',
      'SPAN_CONVERSION_ERROR',
    ]);
    expect(Object.values(SpanSkipReason).sort()).toEqual([...api].sort());
  });
});
