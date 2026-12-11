import { ArgumentsHost, Catch, HttpException, Logger } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import type { Request } from 'express';
import { frames } from './redact';

/**
 * Captures what an unhandled error needs to be diagnosed (where it happened,
 * what kind of error it was, which request) and leaves the response exactly
 * as Nest would have produced it: a generic 500 with no detail. The error's
 * own message is deliberately not logged, since a database error can quote
 * the row that caused it.
 */
@Catch()
export class UnhandledErrorFilter extends BaseExceptionFilter {
  private readonly logger = new Logger('unhandled');

  catch(exception: unknown, host: ArgumentsHost) {
    const isExpected =
      exception instanceof HttpException && exception.getStatus() < 500;

    if (!isExpected) {
      const req = host.switchToHttp().getRequest<Request>();
      const err = exception as {
        name?: string;
        code?: unknown;
        stack?: string;
      };
      this.logger.error({
        event: 'unhandled_error',
        method: req?.method,
        path: req?.originalUrl?.split('?')[0],
        errorName: err?.name,
        errorCode: typeof err?.code === 'string' ? err.code : undefined,
        stack: frames(err?.stack),
      });
    }
    super.catch(exception, host);
  }
}
