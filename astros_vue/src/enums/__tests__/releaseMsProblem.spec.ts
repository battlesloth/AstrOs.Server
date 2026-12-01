// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ReleaseMsProblem } from '@/enums/releaseMsProblem';

// The API module can't be imported here (its `src/...` specifiers don't
// resolve in this project), so its enum is read from the source text. A code
// added on one side only would reach the other as an unknown problem.
const apiSource = readFileSync(
  fileURLToPath(
    new URL(
      '../../../../astros_api/src/models/control_module/uart/sub_modules/maestro/release_ms.ts',
      import.meta.url,
    ),
  ),
  'utf8',
);

function apiEnumValues(): string[] {
  const body = apiSource.match(/export enum ReleaseMsProblem \{([^}]*)\}/);
  if (!body) throw new Error("ReleaseMsProblem not found in the API's release_ms.ts");
  return [...(body[1] ?? '').matchAll(/=\s*'([^']+)'/g)].map((m) => m[1] ?? '');
}

describe('enums/releaseMsProblem', () => {
  it("matches the API's codes", () => {
    const api = apiEnumValues();

    expect(api).toEqual(['RELEASE_MS_NOT_INTEGER', 'RELEASE_MS_OUT_OF_RANGE']);
    expect(Object.values(ReleaseMsProblem).sort()).toEqual([...api].sort());
  });
});
