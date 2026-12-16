// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { refusedField } from '@/utils/firmwareRefusal';

// The API module can't be imported here (its `src/...` specifiers don't
// resolve in this project), so the 409's error code is read from its source
// text. A code changed on one side only would turn every refusal into the
// generic failure toast.
const apiSource = readFileSync(
  fileURLToPath(
    new URL(
      '../../../../astros_api/src/models/networking/firmware_gate_responses.ts',
      import.meta.url,
    ),
  ),
  'utf8',
);

function apiErrorCode(): string {
  const code = apiSource.match(
    /interface FirmwareBelowMinimumResponse \{[^}]*error:\s*'([^']+)'/,
  )?.[1];
  if (code === undefined) {
    throw new Error("FirmwareBelowMinimumResponse's error code not found in the API source");
  }
  return code;
}

describe('refusedField, against the API', () => {
  it("reads a 409 carrying the API's error code", () => {
    const entry = {
      location: 'core',
      controllerName: 'Ashoka',
      reason: 'firmware_below_minimum',
      firmwareVersion: '1.2.2',
      minimum: '1.3.0',
    };
    const refusal = Object.assign(new Error('Request failed with status code 409'), {
      isAxiosError: true,
      response: { status: 409, data: { error: apiErrorCode(), message: '', refused: [entry] } },
    });

    expect(refusedField(refusal)).toEqual({ refused: [entry] });
  });
});
