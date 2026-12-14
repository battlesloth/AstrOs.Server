import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Kysely } from 'kysely';
import { Database } from '../dal/types.js';
import { createKyselyConnection, migrateToLatest } from '../dal/database.js';
import { SettingsRepository } from '../dal/repositories/settings_repository.js';
import { ApiKeyValidator } from './api_key_validator.js';
// The validator's own specifier: src/… would be a separate module instance.
import { logger } from '../logger.js';

function mockRes() {
  const res: any = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  res.sendStatus = vi.fn().mockReturnValue(res);
  return res;
}

describe('ApiKeyValidator', () => {
  let db: Kysely<Database>;

  beforeEach(async () => {
    db = createKyselyConnection().db;
    await migrateToLatest(db);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await db.destroy();
  });

  it('should call next() for valid token', async () => {
    const settings = new SettingsRepository(db);
    await settings.saveSetting('apikey', 'secret-token-123');

    const validator = ApiKeyValidator(db);
    const req: any = { headers: { 'x-token': 'secret-token-123' } };
    const res = mockRes();
    const next = vi.fn();

    await validator(req, res, next);

    expect(next).toHaveBeenCalled();
    expect(res.sendStatus).not.toHaveBeenCalled();
  });

  it('should return 401 when x-token header is missing', async () => {
    const settings = new SettingsRepository(db);
    await settings.saveSetting('apikey', 'secret-token-123');

    const validator = ApiKeyValidator(db);
    const req: any = { headers: {} };
    const res = mockRes();
    const next = vi.fn();

    await validator(req, res, next);

    expect(res.sendStatus).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('should return 401 when token does not match', async () => {
    const settings = new SettingsRepository(db);
    await settings.saveSetting('apikey', 'secret-token-123');

    const validator = ApiKeyValidator(db);
    const req: any = { headers: { 'x-token': 'wrong-token' } };
    const res = mockRes();
    const next = vi.fn();

    await validator(req, res, next);

    expect(res.sendStatus).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  // An unset or empty stored key authenticates nothing (T-031): before, an
  // empty key matched an empty x-token.
  it.each([
    ['no key is stored', 'anything', null],
    ['no key is stored', '', null],
    ['the stored key is empty', '', ''],
    ['the stored key is empty', 'anything', ''],
  ])('should return 401 when %s (x-token %j)', async (_label, header, stored) => {
    if (stored !== null) {
      await new SettingsRepository(db).saveSetting('apikey', stored);
    }
    const validator = ApiKeyValidator(db);
    const req: any = { headers: { 'x-token': header } };
    const res = mockRes();
    const next = vi.fn();

    await validator(req, res, next);

    expect(res.sendStatus).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('should return 500 and log the cause when the settings lookup fails', async () => {
    const failure = new Error('disk I/O error');
    const spy = vi.spyOn(SettingsRepository.prototype, 'getSetting').mockRejectedValueOnce(failure);
    const errorLog = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    const validator = ApiKeyValidator(db);
    const req: any = { headers: { 'x-token': 'anything' } };
    const res = mockRes();
    const next = vi.fn();

    await validator(req, res, next);

    expect(spy).toHaveBeenCalled();
    expect(res.sendStatus).toHaveBeenCalledWith(500);
    expect(next).not.toHaveBeenCalled();
    expect(errorLog).toHaveBeenCalledWith(
      { err: failure },
      'Error retrieving API key from settings',
    );
  });

  it('should cache the apikey between requests', async () => {
    const settings = new SettingsRepository(db);
    await settings.saveSetting('apikey', 'secret-token-123');

    const spy = vi.spyOn(SettingsRepository.prototype, 'getSetting');
    const validator = ApiKeyValidator(db);

    const req: any = { headers: { 'x-token': 'secret-token-123' } };

    // First call — should hit DB
    await validator(req, mockRes(), vi.fn());
    // Second call — should use cache
    await validator(req, mockRes(), vi.fn());
    // Third call — still cached
    await validator(req, mockRes(), vi.fn());

    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });

  it('should not cache a failed lookup', async () => {
    await new SettingsRepository(db).saveSetting('apikey', 'secret-token-123');
    const spy = vi
      .spyOn(SettingsRepository.prototype, 'getSetting')
      .mockRejectedValueOnce(new Error('disk I/O error'));
    const validator = ApiKeyValidator(db);
    const req: any = { headers: { 'x-token': 'secret-token-123' } };

    const first = mockRes();
    await validator(req, first, vi.fn());
    expect(first.sendStatus).toHaveBeenCalledWith(500);
    spy.mockRestore();

    const res = mockRes();
    const next = vi.fn();
    await validator(req, res, next);

    expect(next).toHaveBeenCalled();
    expect(res.sendStatus).not.toHaveBeenCalled();
  });

  // Neither is cached as a key: a key saved later works on the next request,
  // not after the cache TTL.
  it.each([
    ['none stored', null],
    ['an empty key stored', ''],
  ])('should look the key up again after finding %s', async (_label, stored) => {
    if (stored !== null) {
      await new SettingsRepository(db).saveSetting('apikey', stored);
    }
    const validator = ApiKeyValidator(db);
    const req: any = { headers: { 'x-token': 'secret-token-123' } };

    const first = mockRes();
    await validator(req, first, vi.fn());
    expect(first.sendStatus).toHaveBeenCalledWith(401);

    const settings = new SettingsRepository(db);
    await settings.saveSetting('apikey', 'secret-token-123');

    const res = mockRes();
    const next = vi.fn();
    await validator(req, res, next);

    expect(next).toHaveBeenCalled();
    expect(res.sendStatus).not.toHaveBeenCalled();
  });

  // A deleted key stops working once the cache expires.
  it('should stop accepting a deleted key once the cache expires', async () => {
    await new SettingsRepository(db).saveSetting('apikey', 'secret-token-123');
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    const validator = ApiKeyValidator(db);
    const req: any = { headers: { 'x-token': 'secret-token-123' } };

    const first = vi.fn();
    await validator(req, mockRes(), first);
    expect(first).toHaveBeenCalled();

    await db.deleteFrom('settings').where('key', '=', 'apikey').execute();
    clock.mockReturnValue(1_000_000 + 60_000);

    const res = mockRes();
    const next = vi.fn();
    await validator(req, res, next);

    expect(res.sendStatus).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });
});
