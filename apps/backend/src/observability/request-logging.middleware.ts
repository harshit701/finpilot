import { Injectable, Logger, type NestMiddleware } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { SAFE_REQUEST_ID, runWithRequestContext } from './request-context';

/**
 * Gives every request a correlation id (kept from an inbound X-Request-Id if
 * it is plain, otherwise generated), returns it in the response, and writes
 * one line when the response finishes: method, path without its query string,
 * status and duration. Bodies, headers and query strings are never logged.
 */
@Injectable()
export class RequestLoggingMiddleware implements NestMiddleware {
  private readonly logger = new Logger('http');

  use(req: Request, res: Response, next: NextFunction) {
    const inbound = req.header('x-request-id');
    const requestId =
      inbound && SAFE_REQUEST_ID.test(inbound) ? inbound : randomUUID();
    res.setHeader('X-Request-Id', requestId);
    const started = process.hrtime.bigint();

    runWithRequestContext({ requestId }, () => {
      res.on('finish', () => {
        const durationMs = Number(
          (process.hrtime.bigint() - started) / 1_000_000n,
        );
        const user = (req as Request & { user?: { id?: string } }).user;
        const line = {
          event: 'request',
          method: req.method,
          path: req.originalUrl.split('?')[0],
          status: res.statusCode,
          durationMs,
          userId: user?.id,
        };
        // Failures stand out; routine traffic stays at the quiet level.
        if (res.statusCode >= 500) this.logger.error(line);
        else if (res.statusCode >= 400) this.logger.warn(line);
        else this.logger.log(line);
      });
      next();
    });
  }
}
