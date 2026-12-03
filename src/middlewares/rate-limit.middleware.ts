import { isIP } from 'node:net';
import type { RequestHandler } from 'express';
import { AppError } from '../shared/errors/app-error.js';

export function createRateLimit({ maxRequests = 120, windowMs = 60_000 } = {}): RequestHandler {
  const behindRailwayProxy = Boolean(process.env.RAILWAY_SERVICE_ID);
  const requestsByIp = new Map<string, number>();
  let resetAt = 0;

  return (req, res, next) => {
    if (req.method === 'OPTIONS') {
      next();
      return;
    }

    const now = Date.now();
    if (now >= resetAt) {
      requestsByIp.clear();
      resetAt = now + windowMs;
    }

    // Railway's public proxy supplies the client's IP via X-Real-IP.
    const railwayIp = behindRailwayProxy ? req.get('x-real-ip') : undefined;
    const ip = railwayIp && isIP(railwayIp)
      ? railwayIp
      : req.ip ?? req.socket.remoteAddress ?? 'unknown';
    const count = requestsByIp.get(ip) ?? 0;

    if (count >= maxRequests) {
      res.set('Retry-After', String(Math.ceil((resetAt - now) / 1000)));
      next(new AppError(429, 'RATE_LIMIT_EXCEEDED', 'Demasiadas solicitudes. Volvé a intentar más tarde.'));
      return;
    }

    requestsByIp.set(ip, count + 1);
    next();
  };
}
