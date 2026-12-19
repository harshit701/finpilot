import {
  BadRequestException,
  ConflictException,
  GoneException,
  HttpException,
  InternalServerErrorException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  buildErrorEnvelope,
  GENERIC_SERVER_MESSAGE,
  UserFacingException,
} from './error-envelope';

describe('buildErrorEnvelope (Story 9.2)', () => {
  it('keys validation failures by field, all at once', () => {
    const { status, body } = buildErrorEnvelope(
      new BadRequestException([
        'email must be an email',
        'password must be longer than or equal to 10 characters',
        'password must contain a number',
      ]),
    );
    expect(status).toBe(400);
    expect(body.error.code).toBe('VALIDATION_FAILED');
    expect(body.error.fields).toEqual({
      email: 'email must be an email',
      // The first problem for a field is the one shown.
      password: 'password must be longer than or equal to 10 characters',
    });
  });

  it('reads a "field: reason" message as a field problem and drops the prefix', () => {
    const { body } = buildErrorEnvelope(
      new BadRequestException('categoryId: that is an income category'),
    );
    expect(body.error.code).toBe('VALIDATION_FAILED');
    expect(body.error.fields).toEqual({
      categoryId: 'that is an income category',
    });
  });

  it('keeps a plain message as a message, without inventing a field', () => {
    const { body } = buildErrorEnvelope(
      new BadRequestException('The file is empty.'),
    );
    expect(body.error).toEqual({
      code: 'BAD_REQUEST',
      message: 'The file is empty.',
    });
    expect(body.error.fields).toBeUndefined();
  });

  it.each([
    [new UnauthorizedException('Invalid credentials'), 401, 'UNAUTHENTICATED'],
    [new NotFoundException('Transaction not found.'), 404, 'NOT_FOUND'],
    [new ConflictException('Already exists'), 409, 'CONFLICT'],
    [new GoneException('Window passed'), 410, 'GONE'],
  ])('gives a stable code for %#', (err, status, code) => {
    const out = buildErrorEnvelope(err);
    expect(out.status).toBe(status);
    expect(out.body.error.code).toBe(code);
    expect(out.body.error.message).toBeTruthy();
  });

  it('answers a rate limit with one plain message', () => {
    const out = buildErrorEnvelope(
      new HttpException('ThrottlerException: Too Many Requests', 429),
    );
    expect(out.status).toBe(429);
    expect(out.body.error.code).toBe('TOO_MANY_REQUESTS');
    expect(out.body.error.message).not.toMatch(/Throttler/);
  });

  it('never reveals detail for a server error', () => {
    for (const err of [
      new Error(
        'duplicate key value violates unique constraint "users_email_key"',
      ),
      new InternalServerErrorException('select * from users failed'),
      'a thrown string',
    ]) {
      const out = buildErrorEnvelope(err);
      expect(out.status).toBe(500);
      expect(out.body).toEqual({
        error: { code: 'INTERNAL_ERROR', message: GENERIC_SERVER_MESSAGE },
      });
    }
  });

  it('shows a server-side message only when it was written for a person', () => {
    const out = buildErrorEnvelope(
      new UserFacingException('Nothing was added. Try again.'),
    );
    expect(out.status).toBe(500);
    expect(out.body).toEqual({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Nothing was added. Try again.',
      },
    });
  });

  it('always has exactly the documented shape', () => {
    const { body } = buildErrorEnvelope(new NotFoundException('x'));
    expect(Object.keys(body)).toEqual(['error']);
    expect(Object.keys(body.error).sort()).toEqual(['code', 'message']);
  });
});

describe('buildErrorEnvelope for body-parser errors (QA D9)', () => {
  /** The shape http-errors gives body-parser's own failures. */
  const bodyError = (status: number, type: string) =>
    Object.assign(new Error('request entity too large'), {
      status,
      statusCode: status,
      expose: true,
      type,
    });

  it('answers an oversized body with 413 in the envelope', () => {
    const { status, body } = buildErrorEnvelope(
      bodyError(413, 'entity.too.large'),
    );
    expect(status).toBe(413);
    expect(body.error.code).toBe('PAYLOAD_TOO_LARGE');
    expect(body.error.message).not.toMatch(/entity/);
  });

  it('answers malformed JSON with 400 and a plain message', () => {
    const { status, body } = buildErrorEnvelope(
      bodyError(400, 'entity.parse.failed'),
    );
    expect(status).toBe(400);
    expect(body.error.code).toBe('BAD_REQUEST');
  });

  it('still hides an unexpected error behind a generic 500', () => {
    const { status } = buildErrorEnvelope(
      Object.assign(new Error('db down'), { status: 400 }),
    );
    expect(status).toBe(500);
  });
});
