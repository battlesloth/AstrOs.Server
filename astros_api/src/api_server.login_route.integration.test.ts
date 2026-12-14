// POST /api/login through a real ApiServer boot (T-039). The passport
// LocalStrategy verify callback is async and passport doesn't await it, so a
// throw inside it (an unknown username's NoResultError, pbkdf2 on a non-string
// password, a database error, a failure signing the token) used to be an
// unhandled rejection that killed the process. Under vitest such a rejection
// is reported instead of exiting, and the request never answers, so each case
// fails on its own 3 s timeout. The crash cases end with a correct login on
// the same server, which catches a server left stuck afterwards.
import jsonwebtoken from 'jsonwebtoken';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ApiServer } from './api_server.js';
import { UserRepository } from './dal/repositories/user_repository.js';

const JWT_KEY = 'integration-test-key';

describe('POST /api/login', () => {
  let server: ApiServer;
  let port: number;
  let savedJwtKey: string | undefined;

  // User.generateJwt signs with process.env.JWT_KEY (not configOverrides), and
  // the test process loads no .env, so the success path needs it set here.
  beforeAll(async () => {
    savedJwtKey = process.env.JWT_KEY;
    process.env.JWT_KEY = JWT_KEY;
    server = await ApiServer.bootstrap({
      configOverrides: {
        apiPort: 0,
        websocketPort: 0,
        jwtKey: JWT_KEY,
        skipSerialSetup: true,
      },
    });
    port = server.getBoundApiPort();
  });

  afterAll(async () => {
    await server?.shutdown();
    if (savedJwtKey === undefined) delete process.env.JWT_KEY;
    else process.env.JWT_KEY = savedJwtKey;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // migration_0 seeds the single 'admin' user with the password 'password'.
  const login = (body: unknown) =>
    fetch(`http://127.0.0.1:${port}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(3000),
    });

  const expectStillServing = async () => {
    const res = await login({ username: 'admin', password: 'password' });
    expect(res.status).toBe(200);
  };

  it('answers 401 "User not found" for an unknown username, and keeps serving', async () => {
    const res = await login({ username: 'nobody', password: 'x' });

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ message: 'User not found' });
    await expectStillServing();
  });

  it('answers 401 "Password is wrong" for a wrong password', async () => {
    const res = await login({ username: 'admin', password: 'not-the-password' });

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ message: 'Password is wrong' });
  });

  it('answers 401 "Password is wrong" for a non-string password, and keeps serving', async () => {
    const res = await login({ username: 'admin', password: 123 });

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ message: 'Password is wrong' });
    await expectStillServing();
  });

  it('answers 401 "User not found" for a non-string username, and keeps serving', async () => {
    const res = await login({ username: true, password: 'x' });

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ message: 'User not found' });
    await expectStillServing();
  });

  it('answers 500 when signing the token fails, and keeps serving', async () => {
    // generateJwt throws "secretOrPrivateKey must have a value" without
    // JWT_KEY. That runs inside passport's done(null, user), so the verify
    // callback's try must still be around it.
    delete process.env.JWT_KEY;
    try {
      const res = await login({ username: 'admin', password: 'password' });
      expect(res.status).toBe(500);
    } finally {
      process.env.JWT_KEY = JWT_KEY;
    }
    await expectStillServing();
  });

  it('answers 500 when the user lookup hits a database error, and keeps serving', async () => {
    const lookup = vi
      .spyOn(UserRepository.prototype, 'getByUsername')
      .mockRejectedValueOnce(new Error('no such table: users'));

    const res = await login({ username: 'admin', password: 'password' });

    expect(lookup).toHaveBeenCalledWith('admin');
    expect(res.status).toBe(500);
    await expectStillServing();
  });

  it('answers 200 with a token signed for admin on correct credentials', async () => {
    const res = await login({ username: 'admin', password: 'password' });

    expect(res.status).toBe(200);
    const { token } = (await res.json()) as { token: string };
    const claims = jsonwebtoken.verify(token, JWT_KEY) as { name: string };
    expect(claims.name).toBe('admin');
  });
});
