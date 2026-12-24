import { envProblems, validateEnv } from './env.validation';

const SECRET_A = 'a'.repeat(40);
const SECRET_B = 'b'.repeat(40);

/** Settings like the Render test deploy's. */
const good = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://user:pw@host:5432/db',
  JWT_ACCESS_SECRET: SECRET_A,
  JWT_REFRESH_SECRET: SECRET_B,
  JWT_ACCESS_EXPIRES_IN: '15m',
  JWT_REFRESH_EXPIRES_IN: '7d',
  BCRYPT_SALT_ROUNDS: '10',
  ENFORCE_EMAIL_VERIFICATION: 'false',
  APP_BASE_URL: 'https://finpilot.example.app',
  TRUST_PROXY: 'true',
  LOG_LEVEL: 'info',
};

describe('start-up settings check', () => {
  it('accepts the test deploy settings, including LOG_LEVEL=info', () => {
    expect(envProblems(good)).toEqual([]);
    expect(validateEnv(good)).toBe(good);
  });

  it('accepts the CI smoke test settings (http on localhost)', () => {
    expect(
      envProblems({ ...good, APP_BASE_URL: 'http://localhost:4173' }),
    ).toEqual([]);
  });

  it('lists every missing required setting at once', () => {
    const problems = envProblems({ NODE_ENV: 'production' });
    for (const key of [
      'DATABASE_URL',
      'JWT_ACCESS_SECRET',
      'JWT_REFRESH_SECRET',
      'JWT_ACCESS_EXPIRES_IN',
      'JWT_REFRESH_EXPIRES_IN',
      'BCRYPT_SALT_ROUNDS',
      'APP_BASE_URL',
    ]) {
      expect(problems).toContain(`${key} is not set`);
    }
  });

  it('refuses malformed values', () => {
    const problems = envProblems({
      ...good,
      DATABASE_URL: 'mysql://x',
      JWT_ACCESS_EXPIRES_IN: 'fifteen minutes',
      BCRYPT_SALT_ROUNDS: '4',
      ENFORCE_CONSENT: 'yes',
      PORT: '99999',
      LOG_LEVEL: 'loud',
      APP_BASE_URL: 'http://finpilot.example.app',
      PROXY_SHARED_SECRET: 'short',
    });
    expect(problems).toEqual(
      expect.arrayContaining([
        'DATABASE_URL must be a postgres:// or postgresql:// URL',
        'JWT_ACCESS_EXPIRES_IN must be a duration such as 15m or 7d',
        'BCRYPT_SALT_ROUNDS must be a whole number from 10 to 15',
        'ENFORCE_CONSENT must be true or false',
        'PORT must be a whole number from 1 to 65535',
        expect.stringMatching(/^LOG_LEVEL must be one of/),
        'APP_BASE_URL must use https in production',
        'PROXY_SHARED_SECRET must be at least 16 characters',
      ]),
    );
  });

  it('wants long, different JWT secrets in production only', () => {
    expect(
      envProblems({ ...good, JWT_ACCESS_SECRET: 'x', JWT_REFRESH_SECRET: 'x' }),
    ).toEqual(
      expect.arrayContaining([
        'JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must differ',
        'JWT_ACCESS_SECRET must be at least 32 characters in production',
      ]),
    );
    expect(
      envProblems({
        ...good,
        NODE_ENV: 'development',
        JWT_ACCESS_SECRET: 'dev-a',
        JWT_REFRESH_SECRET: 'dev-b',
      }),
    ).toEqual([]);
  });

  it('wants SMTP host, user and password together, with MAIL_FROM', () => {
    expect(envProblems({ ...good, SMTP_HOST: 'smtp.example.com' })).toContain(
      'SMTP_HOST, SMTP_USER and SMTP_PASS must be set together',
    );
    expect(
      envProblems({
        ...good,
        SMTP_HOST: 'smtp.example.com',
        SMTP_USER: 'u',
        SMTP_PASS: 'p',
      }),
    ).toContain('MAIL_FROM is not set (needed when SMTP is set)');
  });

  it('throws with the list, and never includes a value', () => {
    expect(() =>
      validateEnv({ ...good, JWT_ACCESS_SECRET: 'tiny-secret-value' }),
    ).toThrow(/JWT_ACCESS_SECRET must be at least 32 characters/);
    try {
      validateEnv({ ...good, JWT_ACCESS_SECRET: 'tiny-secret-value' });
    } catch (err) {
      expect(String(err)).not.toContain('tiny-secret-value');
    }
  });

  it('is skipped under NODE_ENV=test', () => {
    expect(validateEnv({ NODE_ENV: 'test' })).toEqual({ NODE_ENV: 'test' });
  });
});
