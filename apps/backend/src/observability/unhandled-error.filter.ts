import { ArgumentsHost, Catch, ExceptionFilter, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { buildErrorEnvelope } from '../common/error-envelope';
import { frames } from './redact';

/**
 * The one place an error becomes a response (Story 9.2): every failure leaves
 * as `{ error: { code, message, fields? } }`. An unexpected one is also logged
 * with what it needs to be diagnosed (where it happened, what kind of error,
 * which request), while the response stays a generic 500 with no detail. The
 * error's own message is deliberately not logged, since a database error can
 * quote the row that caused it.
 */
@Catch()
export class UnhandledErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger('unhandled');

  catch(exception: unknown, host: ArgumentsHost) {
    const { status, body } = buildErrorEnvelope(exception);
    // A client error is expected, including one raised by the body parser
    // before Nest (an oversized body), which is not an HttpException.
    const isExpected = status < 500;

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
    host.switchToHttp().getResponse<Response>().status(status).json(body);
  }
}
