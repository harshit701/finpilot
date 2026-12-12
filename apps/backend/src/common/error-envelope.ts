import { HttpException } from '@nestjs/common';

/**
 * The one error shape every endpoint returns (Story 9.2):
 *
 *   { error: { code, message, fields? } }
 *
 * `code` is stable and machine-readable, `message` is plain text for a
 * person, and `fields` (validation only) maps a field name to what is wrong
 * with it, all at once. Nothing here ever carries a stack trace or a
 * database message.
 */
export interface ErrorEnvelope {
  error: {
    code: string;
    message: string;
    fields?: Record<string, string>;
  };
}

/**
 * A server-side failure whose message was written for a person (for example
 * "Nothing was added ... you can try again"). Any other 5xx message is hidden.
 */
export class UserFacingException extends HttpException {
  constructor(message: string, status = 500) {
    super(message, status);
  }
}

export const GENERIC_SERVER_MESSAGE =
  'Something went wrong on our side. Please try again in a moment.';
const VALIDATION_MESSAGE = 'Some details need attention.';
const TOO_MANY_MESSAGE =
  'Several requests were made in a short time. Please wait a little and try again.';

const CODES: Record<number, string> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  405: 'METHOD_NOT_ALLOWED',
  409: 'CONFLICT',
  410: 'GONE',
  413: 'PAYLOAD_TOO_LARGE',
  415: 'UNSUPPORTED_MEDIA_TYPE',
  422: 'UNPROCESSABLE',
  429: 'TOO_MANY_REQUESTS',
};

/** "email must be an email" -> email; "categoryId: that is ..." -> categoryId. */
function splitField(text: string): { field: string; detail: string } | null {
  const prefixed = /^([a-z_][\w.[\]]*):\s+(.+)$/s.exec(text);
  if (prefixed) return { field: prefixed[1], detail: prefixed[2] };
  const validator = /^([a-z_][\w.[\]]*)\s+(\S.*)$/s.exec(text);
  // class-validator opens with the property name, then a lowercase verb phrase.
  if (validator && /^[a-z]/.test(validator[2])) {
    return { field: validator[1], detail: text };
  }
  return null;
}

function textOf(response: unknown): string[] {
  if (typeof response === 'string') return [response];
  if (response && typeof response === 'object') {
    const message = (response as { message?: unknown }).message;
    if (Array.isArray(message)) return message.map(String);
    if (typeof message === 'string') return [message];
  }
  return [];
}

/** Turns anything thrown into the envelope and the status to send it with. */
export function buildErrorEnvelope(exception: unknown): {
  status: number;
  body: ErrorEnvelope;
} {
  if (!(exception instanceof HttpException)) {
    return {
      status: 500,
      body: {
        error: { code: 'INTERNAL_ERROR', message: GENERIC_SERVER_MESSAGE },
      },
    };
  }

  const status = exception.getStatus();
  if (status >= 500) {
    if (exception instanceof UserFacingException) {
      return {
        status,
        body: { error: { code: 'INTERNAL_ERROR', message: exception.message } },
      };
    }
    return {
      status,
      body: {
        error: { code: 'INTERNAL_ERROR', message: GENERIC_SERVER_MESSAGE },
      },
    };
  }

  const messages = textOf(exception.getResponse());
  const code = CODES[status] ?? 'BAD_REQUEST';

  if (status === 429) {
    return {
      status,
      body: { error: { code, message: TOO_MANY_MESSAGE } },
    };
  }

  if (status === 400) {
    const fields: Record<string, string> = {};
    const loose: string[] = [];
    for (const text of messages) {
      const parts = splitField(text);
      if (parts) {
        // The first problem found for a field is the one shown.
        fields[parts.field] ??= parts.detail;
      } else {
        loose.push(text);
      }
    }
    if (Object.keys(fields).length > 0) {
      return {
        status,
        body: {
          error: {
            code: 'VALIDATION_FAILED',
            message: loose[0] ?? VALIDATION_MESSAGE,
            fields,
          },
        },
      };
    }
  }

  return {
    status,
    body: {
      error: {
        code,
        message: messages.join(' ') || exception.message || 'Request failed.',
      },
    },
  };
}
