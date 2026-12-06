// Pins the route-registration placement for the panic-state routes. The handler
// logic is unit-tested next door (animation_queue.test.ts proves the observable;
// the frontend store/handler tests prove the client side), but those CANNOT
// detect wiring placement — a route registered in the wrong setup phase returns
// 404 under `skipSerialSetup: true`. Only a real-ApiServer boot catches it.
// Mirrors firmware_lock_state_controller.integration.test.ts. Since T-031 it
// also pins the routes' credentials: a JWT or the API key on both panic
// routes, a sample of JWT-only routes refusing the key, and both API-key
// routes refusing a JWT.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import jsonwebtoken from 'jsonwebtoken';
import { ApiServer } from './api_server.js';

const JWT_KEY = 'integration-test-key';
const API_KEY = 'screen-api-key';
// express-jwt's answer, through the app's error handler; the API key check
// answers a plain-text 401 instead.
const NO_JWT = { message: 'No authorization token was found' };

// Ephemeral ports + in-memory DB (NODE_ENV=test) + skipSerialSetup → a
// hermetic boot that finishes in milliseconds (no PTY, no stub master). Each
// test boots its own server, so the API key validator's cache starts empty.
function boot(): Promise<ApiServer> {
  return ApiServer.bootstrap({
    configOverrides: {
      apiPort: 0,
      websocketPort: 0,
      jwtKey: JWT_KEY,
      skipSerialSetup: true,
    },
  });
}

function signJwt(): string {
  return jsonwebtoken.sign(
    { name: 'integration-test', exp: Math.floor(Date.now() / 1000) + 3600 },
    JWT_KEY,
  );
}

describe('Panic-state route registration under skipSerialSetup: true', () => {
  let server: ApiServer | undefined;

  beforeEach(() => {
    server = undefined;
  });

  afterEach(async () => {
    if (server) {
      await server.shutdown();
    }
  });

  it('registers GET /api/panicState (unauth) and POST /api/panicClear (auth)', async () => {
    server = await boot();

    const port = server.getBoundApiPort();

    // GET /panicState is unauthenticated (mirrors /system/status, /lock-state) —
    // expect 200 with the fresh-boot state. A 404 here would mean the route was
    // registered in a setup phase that skipSerialSetup never reaches.
    const stateRes = await fetch(`http://127.0.0.1:${port}/api/panicState`);
    expect(stateRes.status).toBe(200);
    const body = (await stateRes.json()) as { inPanicStop: boolean };
    expect(body.inPanicStop).toBe(false);

    // POST /panicClear requires auth — without a credential it is rejected
    // with 401 (route registered + auth ran), not 404 (never registered).
    const clearRes = await fetch(`http://127.0.0.1:${port}/api/panicClear`, { method: 'POST' });
    expect(clearRes.status).toBe(401);
  });
});

// T-031: /panicStop and /panicClear accept a JWT or the API key (`x-token`), for
// AstrOs.Screen, which can't hold a JWT. Every other route keeps its own auth.
describe('Panic routes accept a JWT or the API key', () => {
  let server: ApiServer | undefined;

  beforeEach(() => {
    server = undefined;
  });

  afterEach(async () => {
    if (server) {
      await server.shutdown();
    }
  });

  let port = 0;

  async function start(): Promise<void> {
    server = await boot();
    port = server.getBoundApiPort();
  }

  function url(path: string): string {
    return `http://127.0.0.1:${port}/api${path}`;
  }

  // Stores the key the way the Utility page does.
  async function setApiKey(value: string): Promise<void> {
    const res = await fetch(url('/settings'), {
      method: 'PUT',
      headers: { Authorization: `Bearer ${signJwt()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: 'apikey', value }),
    });
    expect(res.status).toBe(200);
  }

  function post(path: string, headers: Record<string, string> = {}): Promise<Response> {
    return fetch(url(path), { method: 'POST', headers });
  }

  it('clears panic with the stored API key', async () => {
    await start();
    await setApiKey(API_KEY);

    const res = await post('/panicClear', { 'x-token': API_KEY });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ message: 'success' });
  });

  it('refuses /panicClear with a wrong API key', async () => {
    await start();
    await setApiKey(API_KEY);

    expect((await post('/panicClear', { 'x-token': 'wrong-key' })).status).toBe(401);
  });

  // As before T-031: the JWT check answers a request with no credential.
  it.each(['/panicStop', '/panicClear'])(
    'answers %s with no credential as before',
    async (path) => {
      await start();
      await setApiKey(API_KEY);

      const res = await post(path);

      expect(res.status).toBe(401);
      expect(await res.json()).toEqual(NO_JWT);
    },
  );

  // Any Authorization header means the JWT check, so a valid key can't stand
  // in for a missing or bad JWT.
  it('judges an empty Authorization header by the JWT check, even with the key', async () => {
    await start();
    await setApiKey(API_KEY);

    const res = await post('/panicClear', { Authorization: '', 'x-token': API_KEY });

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual(NO_JWT);
  });

  it('still clears panic with a JWT', async () => {
    await start();

    const res = await post('/panicClear', { Authorization: `Bearer ${signJwt()}` });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ message: 'success' });
  });

  // Serial is skipped, so the serial guard answers once auth has passed: a 503
  // proves the API key was accepted (a refused key is 401, a missing route 404).
  it('lets /panicStop through to the serial guard with the stored API key', async () => {
    await start();
    await setApiKey(API_KEY);

    const res = await post('/panicStop', { 'x-token': API_KEY });

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ message: 'Serial services unavailable' });
  });

  // The web UI's Stop All.
  it('lets /panicStop through to the serial guard with a JWT', async () => {
    await start();

    const res = await post('/panicStop', { Authorization: `Bearer ${signJwt()}` });

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ message: 'Serial services unavailable' });
  });

  it('refuses /panicStop with a wrong API key', async () => {
    await start();
    await setApiKey(API_KEY);

    expect((await post('/panicStop', { 'x-token': 'wrong-key' })).status).toBe(401);
  });

  // A sample: a route that took the key would answer 503 (serial skipped) or
  // 200, not the JWT check's 401.
  it.each([
    ['POST', '/directcommand'],
    ['GET', '/scripts/run?id=x'],
    ['GET', '/scripts/all'],
    ['GET', '/locations/synccontrollers'],
    ['GET', '/settings?key=apikey'],
  ])('keeps the JWT-only route %s %s refusing the API key', async (method, path) => {
    await start();
    await setApiKey(API_KEY);

    const res = await fetch(url(path), { method, headers: { 'x-token': API_KEY } });

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual(NO_JWT);
  });

  it.each(['/remotecontrol?id=x', '/remotecontrolsync'])(
    'keeps the API-key route %s refusing a JWT',
    async (path) => {
      await start();
      await setApiKey(API_KEY);

      const res = await fetch(url(path), { headers: { Authorization: `Bearer ${signJwt()}` } });

      expect(res.status).toBe(401);
    },
  );

  // The Screen's page sync, through the same validator.
  it('serves /remotecontrolsync with the stored API key', async () => {
    await start();
    await setApiKey(API_KEY);

    const res = await fetch(url('/remotecontrolsync'), { headers: { 'x-token': API_KEY } });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ pages: [] });
  });

  describe('an unset or empty stored key authenticates nothing', () => {
    it('refuses an empty x-token when no key is stored', async () => {
      await start();

      expect((await post('/panicClear', { 'x-token': '' })).status).toBe(401);
    });

    it('refuses an empty x-token when the stored key is empty', async () => {
      await start();
      await setApiKey('');

      expect((await post('/panicClear', { 'x-token': '' })).status).toBe(401);
    });

    // The fix is in ApiKeyValidator, so the Screen's own routes get it too.
    // Serial is skipped: a 503 here would mean the empty key was accepted.
    it('refuses an empty x-token on /remotecontrol when the stored key is empty', async () => {
      await start();
      await setApiKey('');

      const res = await fetch(url('/remotecontrol?id=x'), { headers: { 'x-token': '' } });

      expect(res.status).toBe(401);
    });
  });
});
