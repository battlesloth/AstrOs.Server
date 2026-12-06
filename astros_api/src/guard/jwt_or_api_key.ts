import { RequestHandler } from 'express';

/**
 * Accepts either credential on a route that AstrOs.Screen, which can't hold a
 * JWT, shares with the web UI (T-031: `/panicStop`, `/panicClear`).
 *
 * A request that carries `x-token` and no `Authorization` header is checked by
 * `apiKey`. Every other request goes to `jwt`, exactly as on a JWT-only route:
 * one with both headers is judged by its JWT alone, and one with neither gets
 * the JWT check's 401.
 */
export function JwtOrApiKey(jwt: RequestHandler, apiKey: RequestHandler): RequestHandler {
  return (req, res, next) => {
    if (req.headers.authorization === undefined && req.headers['x-token'] !== undefined) {
      return apiKey(req, res, next);
    }
    return jwt(req, res, next);
  };
}
