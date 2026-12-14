// POST /api/login through a real ApiServer boot (T-039). The passport
// LocalStrategy verify callback was async and passport doesn't await it, so a
// throw inside it (an unknown username's NoResultError, a non-string username
// SQLite can't bind, pbkdf2 on a non-string password, a database error, a
// failure signing the token) was an unhandled rejection that killed the
// process. Under vitest such a rejection is reported instead of exiting, and
// the request never answers, so each request case fails on its own 3 s
// timeout. The request crash cases end with a correct login on the same
// server, which catches a server left stuck afterwards. The last-resort test
// calls verifyLogin directly, with no request.
import jsonwebtoken from 'jsonwebtoken';
import type { MockInstance } from 'vitest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiServer } from './api_server.js';
import { UserRepository } from './dal/repositories/user_repository.js';
// The specifier api_server.ts imports the logger by (CLAUDE.md Vitest gotchas).
import { logger } from './logger.js';

const JWT_KEY = 'integration-test-key';

// Two requests at up to 3 s each can pass vitest's 5 s default.
describe('POST /api/login', { timeout: 10_000 }, () => {
  let server: ApiServer;
  let port: number;
  let savedJwtKey: string | undefined;
  let logError: MockInstance;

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
    try {
      await server?.shutdown();
    } finally {
      if (savedJwtKey === undefined) delete process.env.JWT_KEY;
      else process.env.JWT_KEY = savedJwtKey;
    }
  });

  beforeEach(() => {
    logError = vi.spyOn(logger, 'error');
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

  // The strategy's own error lines. A bad credential is a 401, not an error:
  // one of these on a 401 means the verify callback ran on past its answer.
  const loginFailureLogs = () =>
    logError.mock.calls.filter((args) =>
      args.some((a) => typeof a === 'string' && a.startsWith('Login failed')),
    );

  it('answers 401 "User not found" for an unknown username, and keeps serving', async () => {
    const res = await login({ username: 'nobody', password: 'x' });

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ message: 'User not found' });
    expect(loginFailureLogs()).toEqual([]);
    await expectStillServing();
  });

  it('answers 401 "Password is wrong" for a wrong password', async () => {
    const res = await login({ username: 'admin', password: 'not-the-password' });

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ message: 'Password is wrong' });
    expect(loginFailureLogs()).toEqual([]);
  });

  it('answers 401 "Password is wrong" for a non-string password, and keeps serving', async () => {
    const res = await login({ username: 'admin', password: 123 });

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ message: 'Password is wrong' });
    expect(loginFailureLogs()).toEqual([]);
    await expectStillServing();
  });

  it('answers 401 "User not found" for a non-string username, and keeps serving', async () => {
    const res = await login({ username: true, password: 'x' });

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ message: 'User not found' });
    expect(loginFailureLogs()).toEqual([]);
    await expectStillServing();
  });

  it('answers 401 "Missing credentials" when the password is absent', async () => {
    // passport-local refuses before the verify callback runs; the login
    // handler answers every refusal 401 with passport's info.
    const res = await login({ username: 'admin' });

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ message: 'Missing credentials' });
    expect(loginFailureLogs()).toEqual([]);
  });

  it('answers 500 when signing the token fails, and keeps serving', async () => {
    // generateJwt throws "secretOrPrivateKey must have a value" without
    // JWT_KEY. That runs inside passport's done(null, user), so checkLogin's
    // try must still be around it.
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
    // A SqliteError carries `code`; the 500 body must not echo it.
    const dbError = Object.assign(new Error('no such table: users'), { code: 'SQLITE_ERROR' });
    const lookup = vi
      .spyOn(UserRepository.prototype, 'getByUsername')
      .mockRejectedValueOnce(dbError);

    const res = await login({ username: 'admin', password: 'password' });

    expect(lookup).toHaveBeenCalledWith('admin');
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({});
    // pino keeps an error only in the first argument (`{ err }` or the Error
    // itself); after a message string it's dropped.
    expect(logError).toHaveBeenCalledWith({ err: dbError }, 'Login failed with an error');
    await expectStillServing();
  });

  it('logs, and never rejects, when answering the request itself throws', async () => {
    // The login handler runs inside done(). If it throws after answering
    // (headers sent), the catch's own done() throws too; passport doesn't
    // await the callback, so that must not become an unhandled rejection.
    const thrown: Error[] = [];
    const done = () => {
      const err = new Error(`done failed ${thrown.length + 1}`);
      thrown.push(err);
      throw err;
    };
    const verify = (
      server as unknown as {
        verifyLogin: (username: unknown, password: unknown, done: () => void) => void;
      }
    ).verifyLogin.bind(server);

    verify('admin', 'password', done);

    await vi.waitFor(() =>
      expect(logError).toHaveBeenCalledWith(
        { err: thrown[1] },
        'Login failed after answering the request',
      ),
    );
    expect(thrown).toHaveLength(2);
  });

  it('answers 200 with a token signed for admin on correct credentials', async () => {
    const res = await login({ username: 'admin', password: 'password' });

    expect(res.status).toBe(200);
    const { token } = (await res.json()) as { token: string };
    const claims = jsonwebtoken.verify(token, JWT_KEY) as { name: string };
    expect(claims.name).toBe('admin');
  });
});
