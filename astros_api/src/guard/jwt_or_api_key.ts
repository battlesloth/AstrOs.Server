import { RequestHandler } from 'express';

/**
 * Accepts either credential on a route that AstrOs.Screen, which can't hold a
 * JWT, shares with the web UI (T-031: `/panicStop`, `/panicClear`).
 *
 * A request that carries `x-token` and no `Authorization` header is checked by
 * `apiKey`. Every other request goes to `jwt`, exactly as on a JWT-only route:
 * one with both headers, or an empty `Authorization`, is judged by the JWT
 * check alone, and one with neither gets the JWT check's 401.
 */
export function JwtOrApiKey(jwt: RequestHandler, apiKey: RequestHandler): RequestHandler {
  return (req, res, next) => {
    const check =
      req.headers.authorization === undefined && req.headers['x-token'] !== undefined
        ? apiKey
        : jwt;
    // Express 4 drops a handler's promise, and an unhandled rejection ends the
    // process: a check that fails asynchronously goes to the error handler.
    // Never with a falsy value: next() with no error means "authenticated".
    return Promise.resolve(check(req, res, next)).catch((err) =>
      next(err || new Error('Credential check failed')),
    );
  };
}
