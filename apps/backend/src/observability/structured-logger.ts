import type { LoggerService } from '@nestjs/common';
import { getRequestId } from './request-context';
import { frames, redact, redactText } from './redact';

const ORDER: Record<string, number> = {
  verbose: 0,
  debug: 1,
  log: 2,
  // Common name for the same level; render.yaml sets LOG_LEVEL=info.
  info: 2,
  warn: 3,
  error: 4,
  fatal: 5,
};

/** The level used when LOG_LEVEL is unset: quiet in production, chatty locally. */
export function defaultLevel(env: string | undefined): string {
  return env === 'production' ? 'log' : 'debug';
}

type Sink = (line: string) => void;

/**
 * One JSON object per line, so logs can be queried. Every line carries the
 * request's correlation id when there is one, and everything passes through
 * redaction before it is written. Levels below the configured one are dropped.
 */
export class StructuredLogger implements LoggerService {
  private readonly threshold: number;

  constructor(
    level: string = defaultLevel(process.env.NODE_ENV),
    private readonly sink: Sink = (line) => process.stdout.write(line + '\n'),
  ) {
    this.threshold = ORDER[level] ?? ORDER.log;
  }

  log(message: unknown, ...rest: unknown[]) {
    this.write('log', message, rest);
  }
  warn(message: unknown, ...rest: unknown[]) {
    this.write('warn', message, rest);
  }
  debug(message: unknown, ...rest: unknown[]) {
    this.write('debug', message, rest);
  }
  verbose(message: unknown, ...rest: unknown[]) {
    this.write('verbose', message, rest);
  }
  fatal(message: unknown, ...rest: unknown[]) {
    this.write('fatal', message, rest);
  }
  error(message: unknown, ...rest: unknown[]) {
    this.write('error', message, rest);
  }

  private write(level: string, message: unknown, rest: unknown[]) {
    if ((ORDER[level] ?? 0) < this.threshold) return;

    // Nest passes the context name last, and for errors a stack just before it.
    const params = [...rest];
    const context =
      typeof params[params.length - 1] === 'string' && params.length > 0
        ? (params.pop() as string)
        : undefined;
    const stack =
      level === 'error' && typeof params[0] === 'string'
        ? frames(params.shift() as string)
        : undefined;

    const line: Record<string, unknown> = {
      ts: new Date().toISOString(),
      level,
      context,
      requestId: getRequestId(),
      msg: typeof message === 'string' ? redactText(message) : redact(message),
    };
    if (stack && stack.length) line.stack = stack;
    if (params.length) line.data = redact(params);

    this.sink(JSON.stringify(line));
  }
}
