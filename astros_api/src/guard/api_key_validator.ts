import { RequestHandler } from 'express';
import { SettingsRepository } from '../dal/repositories/settings_repository.js';
import { logger } from '../logger.js';
import { Kysely, NoResultError } from 'kysely';
import { Database } from '../dal/types.js';

const API_KEY_CACHE_TTL_MS = 60_000;

export function ApiKeyValidator(db: Kysely<Database>): RequestHandler {
  let cachedKey: string | null = null;
  let cachedAt = 0;

  return async (req, res, next) => {
    // No request object here: the root logger has no req serializer, so it
    // would write the x-token and any Bearer JWT to the downloadable logs.
    logger.info('Validating API key');

    let token: string | null = cachedKey;
    const now = Date.now();

    if (token === null || now - cachedAt >= API_KEY_CACHE_TTL_MS) {
      try {
        // An empty key reads as none (null), so only a real key is ever
        // cached: after finding none, a key saved later works on the next
        // request.
        token = (await new SettingsRepository(db).getSetting('apikey')) || null;
        cachedKey = token;
        cachedAt = now;
      } catch (error) {
        cachedKey = null;
        cachedAt = 0;
        // NoResultError means no row: no key is stored, and the 401 below
        // answers. Anything else is a real lookup failure.
        if (!(error instanceof NoResultError)) {
          logger.error({ err: error }, 'Error retrieving API key from settings');
          res.sendStatus(500);
          return;
        }
        token = null;
      }
    }

    // An unset or empty key authenticates nothing: an empty key would
    // otherwise match an empty x-token.
    if (token === null) {
      logger.warn('API key not set');
      res.sendStatus(401);
      return;
    }

    if (req.headers['x-token'] === undefined) {
      logger.warn('API key missing');
      res.sendStatus(401);
      return;
    }

    if (req.headers['x-token'] !== token) {
      logger.warn('Invalid API key');
      res.sendStatus(401);
      return;
    }
    next();
  };
}
