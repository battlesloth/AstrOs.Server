// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { INVALID_RELEASE_MS_MESSAGE, RELEASE_MS_ENTRY_FIELDS } from '@/utils/maestroReleaseMs';

// The API modules can't be imported here (their `src/...` specifiers don't
// resolve in this project), so the refusal's shape is read from the source.
// A renamed message or field would make every refused save show the raw
// "Request failed with status code 400", or name no channel.
function apiSource(path: string): string {
  return readFileSync(
    fileURLToPath(new URL(`../../../../astros_api/src/${path}`, import.meta.url)),
    'utf8',
  );
}

describe('the refused save, against the API', () => {
  it("matches the controller's message", () => {
    const controller = apiSource('controllers/locations_controller.ts');
    const reply = controller.match(/res\.json\(\{\s*message:\s*'([^']+)',\s*problems\s*\}\)/);

    expect(reply?.[1]).toBe(INVALID_RELEASE_MS_MESSAGE);
  });

  it("matches the fields of the API's ReleaseMsProblemEntry", () => {
    const releaseMs = apiSource('models/control_module/uart/sub_modules/maestro/release_ms.ts');
    const body = releaseMs.match(/export interface ReleaseMsProblemEntry \{([^}]*)\}/);
    if (!body) throw new Error("ReleaseMsProblemEntry not found in the API's release_ms.ts");
    const fields = [...(body[1] ?? '').matchAll(/^\s*(\w+):/gm)].map((m) => m[1]);

    expect(fields.sort()).toEqual([...RELEASE_MS_ENTRY_FIELDS].sort());
  });
});
