// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SCRIPT_NOT_CONVERTED_MESSAGE, ScriptUploadProblem } from '@/enums/scriptUploadProblem';

// Read from the API source text, as spanSkipReason.spec.ts does, so the Vue
// project never imports API files (an API module's `src/...` imports don't
// resolve here). A code added on one side only would get the general
// "couldn't be prepared" text; a renamed message would make every refusal
// look like any other failure.
const apiSource = readFileSync(
  fileURLToPath(
    new URL('../../../../astros_api/src/scripting/script_upload_problem.ts', import.meta.url),
  ),
  'utf8',
);

function apiEnumValues(): string[] {
  const body = apiSource.match(/export enum ScriptUploadProblem \{([^}]*)\}/);
  if (!body) throw new Error("ScriptUploadProblem not found in the API's script_upload_problem.ts");
  return [...(body[1] ?? '').matchAll(/=\s*'([^']+)'/g)].map((m) => m[1] ?? '');
}

function apiMessage(): string | undefined {
  return apiSource.match(/export const SCRIPT_NOT_CONVERTED_MESSAGE = '([^']+)'/)?.[1];
}

describe('enums/scriptUploadProblem', () => {
  it("matches the API's codes", () => {
    const api = apiEnumValues();

    expect(api).toEqual([
      'SCRIPT_CHANNEL_UNAVAILABLE',
      'SCRIPT_EVENT_INVALID',
      'SCRIPT_CONVERSION_FAILED',
      'SCRIPT_CHANNEL_NEEDS_REPAIR',
    ]);
    expect(Object.values(ScriptUploadProblem).sort()).toEqual([...api].sort());
  });

  it("matches the API's refusal message", () => {
    expect(apiMessage()).toBe('script_not_converted');
    expect(SCRIPT_NOT_CONVERTED_MESSAGE).toBe(apiMessage());
  });
});
