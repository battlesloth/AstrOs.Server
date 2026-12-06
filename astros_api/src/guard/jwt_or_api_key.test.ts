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

  // The web UI's requests are judged exactly as before, whatever else they carry.
  it('checks the JWT alone when both are sent', () => {
    const { jwt, apiKey } = run({ authorization: 'Bearer t', 'x-token': 'key' });

    expect(jwt).toHaveBeenCalled();
    expect(apiKey).not.toHaveBeenCalled();
  });

  // The JWT check answers a request with no credential: 401, as before T-031.
  it('checks the JWT when neither is sent', () => {
    const { jwt, apiKey } = run({});

    expect(jwt).toHaveBeenCalled();
    expect(apiKey).not.toHaveBeenCalled();
  });
});
