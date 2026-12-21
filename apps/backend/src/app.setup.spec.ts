import type { NextFunction, Request, Response } from 'express';
import {
  apiDocsEnabled,
  PROXY_SECRET_HEADER,
  requireProxySecret,
  trustProxyValue,
} from './app.setup';

function run(
  env: Record<string, string | undefined>,
  path: string,
  headers: Record<string, string> = {},
) {
  const req = {
    path,
    get: (name: string) => headers[name.toLowerCase()],
  } as unknown as Request;
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(body: unknown) {
      this.body = body;
      return this;
    },
  };
  const next = jest.fn() as unknown as NextFunction;
  requireProxySecret(env)(req, res as unknown as Response, next);
  return { passed: (next as jest.Mock).mock.calls.length === 1, res };
}

describe('app setup', () => {
  it('turns the API docs off in production unless asked for (QA D11)', () => {
    expect(apiDocsEnabled({ NODE_ENV: 'production' })).toBe(false);
    expect(apiDocsEnabled({ NODE_ENV: 'development' })).toBe(true);
    expect(apiDocsEnabled({})).toBe(true);
    expect(
      apiDocsEnabled({ NODE_ENV: 'production', ENABLE_API_DOCS: 'true' }),
    ).toBe(true);
    expect(
      apiDocsEnabled({ NODE_ENV: 'development', ENABLE_API_DOCS: 'false' }),
    ).toBe(false);
  });

  it('reads TRUST_PROXY as Express expects it', () => {
    expect(trustProxyValue(undefined)).toBeUndefined();
    expect(trustProxyValue('')).toBeUndefined();
    expect(trustProxyValue('1')).toBe(1);
    expect(trustProxyValue('true')).toBe(true);
    expect(trustProxyValue('false')).toBe(false);
    expect(trustProxyValue('loopback')).toBe('loopback');
  });

  describe('proxy secret', () => {
    const env = { PROXY_SHARED_SECRET: 'a-long-random-value' };

    it('lets everything through when no secret is set', () => {
      expect(run({}, '/api/v1/transactions').passed).toBe(true);
    });

    it('answers 404 without the header or with a wrong one', () => {
      const none = run(env, '/api/v1/transactions');
      expect(none.passed).toBe(false);
      expect(none.res.statusCode).toBe(404);
      expect(none.res.body).toEqual({
        error: { code: 'NOT_FOUND', message: 'Not found' },
      });
      expect(
        run(env, '/api/v1/auth/login', { [PROXY_SECRET_HEADER]: 'guess' })
          .passed,
      ).toBe(false);
    });

    it('lets a request with the right header through', () => {
      expect(
        run(env, '/api/v1/auth/login', {
          [PROXY_SECRET_HEADER]: 'a-long-random-value',
        }).passed,
      ).toBe(true);
    });

    it("keeps the health check open for Render's probe", () => {
      expect(run(env, '/api/v1/health').passed).toBe(true);
    });
  });
});
