import { describe, it, expect, vi } from 'vitest';
import { JwtOrApiKey } from './jwt_or_api_key.js';

function run(headers: Record<string, string>) {
  const jwt = vi.fn();
  const apiKey = vi.fn();
  const req: any = { headers };
  const res: any = {};
  const next = vi.fn();

  JwtOrApiKey(jwt, apiKey)(req, res, next);

  return { jwt, apiKey, req, res, next };
}

describe('JwtOrApiKey', () => {
  it('checks the API key when only x-token is sent', () => {
    const { jwt, apiKey, req, res, next } = run({ 'x-token': 'key' });

    expect(apiKey).toHaveBeenCalledWith(req, res, next);
    expect(jwt).not.toHaveBeenCalled();
  });

  // An empty x-token is still the API-key path; the validator refuses it.
  it('checks the API key when x-token is empty', () => {
    const { jwt, apiKey } = run({ 'x-token': '' });

    expect(apiKey).toHaveBeenCalled();
    expect(jwt).not.toHaveBeenCalled();
  });

  it('checks the JWT when only Authorization is sent', () => {
    const { jwt, apiKey, req, res, next } = run({ authorization: 'Bearer t' });

    expect(jwt).toHaveBeenCalledWith(req, res, next);
    expect(apiKey).not.toHaveBeenCalled();
  });

  // A valid key can't rescue a bad JWT.
  it('checks the JWT alone when both are sent', () => {
    const { jwt, apiKey } = run({ authorization: 'Bearer t', 'x-token': 'key' });

    expect(jwt).toHaveBeenCalled();
    expect(apiKey).not.toHaveBeenCalled();
  });

  // Any Authorization header, even an empty one, means the JWT check.
  it('checks the JWT when Authorization is empty and x-token is sent', () => {
    const { jwt, apiKey } = run({ authorization: '', 'x-token': 'key' });

    expect(jwt).toHaveBeenCalled();
    expect(apiKey).not.toHaveBeenCalled();
  });

  // Express 4 drops a handler's promise, and an unhandled rejection ends the
  // process: the guard hands a failure to next instead.
  it.each(['jwt', 'apiKey'] as const)('passes a failure of the %s check to next', async (which) => {
    const failure = new Error('lookup failed');
    const failing = vi.fn().mockRejectedValue(failure);
    const passing = vi.fn();
    const [jwt, apiKey] = which === 'jwt' ? [failing, passing] : [passing, failing];
    const headers: Record<string, string> =
      which === 'jwt' ? { authorization: 'Bearer t' } : { 'x-token': 'key' };
    const next = vi.fn();

    await JwtOrApiKey(jwt, apiKey)({ headers } as any, {} as any, next);

    expect(failing).toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledWith(failure);
  });

  // next() with no error means "authenticated": a check that rejects with a
  // falsy value must still reach the error handler.
  it('fails closed when a check rejects without an error', async () => {
    const apiKey = vi.fn().mockRejectedValue(undefined);
    const next = vi.fn();

    await JwtOrApiKey(vi.fn(), apiKey)({ headers: { 'x-token': 'key' } } as any, {} as any, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0]?.[0]).toBeInstanceOf(Error);
  });

  // The JWT check answers a request with no credential: 401, as before T-031.
  it('checks the JWT when neither is sent', () => {
    const { jwt, apiKey } = run({});

    expect(jwt).toHaveBeenCalled();
    expect(apiKey).not.toHaveBeenCalled();
  });
});
