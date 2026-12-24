/**
 * Start-up checks for the API's settings (Story 9.1, QA traceability gap).
 * A missing or malformed setting stops the API at boot with every problem
 * listed, instead of surfacing later as a 500 on the first request that needs
 * it. Values are checked, never printed, so a secret cannot end up in a log.
 *
 * Skipped when NODE_ENV=test: test files boot the app with partial settings
 * on purpose. The unit tests call validateEnv() directly.
 */

type Env = Record<string, unknown>;

const DURATION = /^\d+(ms|s|m|h|d|w|y)?$/;
const BOOLEAN = ['true', 'false'];
const NODE_ENVS = ['development', 'production', 'test'];
// The logger's levels, plus "info", which it reads as "log".
const LOG_LEVELS = [
  'verbose',
  'debug',
  'log',
  'info',
  'warn',
  'error',
  'fatal',
];
const MIN_PRODUCTION_SECRET = 32;
const MIN_PROXY_SECRET = 16;

const str = (env: Env, key: string): string | undefined => {
  const value = env[key];
  if (typeof value !== 'string' && typeof value !== 'number') return undefined;
  const text = String(value).trim();
  return text === '' ? undefined : text;
};

function isInt(value: string, min: number, max: number): boolean {
  if (!/^\d+$/.test(value)) return false;
  const n = Number(value);
  return n >= min && n <= max;
}

function localHost(url: URL): boolean {
  return ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
}

/** Every problem with the settings, in plain words. Empty when all is well. */
export function envProblems(env: Env): string[] {
  const problems: string[] = [];
  const production = str(env, 'NODE_ENV') === 'production';

  const required = (key: string) => {
    if (!str(env, key)) problems.push(`${key} is not set`);
    return str(env, key);
  };

  const nodeEnv = str(env, 'NODE_ENV');
  if (nodeEnv && !NODE_ENVS.includes(nodeEnv)) {
    problems.push(`NODE_ENV must be one of ${NODE_ENVS.join(', ')}`);
  }

  const databaseUrl = required('DATABASE_URL');
  if (databaseUrl && !/^postgres(ql)?:\/\//.test(databaseUrl)) {
    problems.push('DATABASE_URL must be a postgres:// or postgresql:// URL');
  }

  const access = required('JWT_ACCESS_SECRET');
  const refresh = required('JWT_REFRESH_SECRET');
  if (access && refresh && access === refresh) {
    problems.push('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must differ');
  }
  if (production) {
    for (const [key, value] of [
      ['JWT_ACCESS_SECRET', access],
      ['JWT_REFRESH_SECRET', refresh],
    ] as const) {
      if (value && value.length < MIN_PRODUCTION_SECRET) {
        problems.push(
          `${key} must be at least ${MIN_PRODUCTION_SECRET} characters in production`,
        );
      }
    }
  }

  for (const key of ['JWT_ACCESS_EXPIRES_IN', 'JWT_REFRESH_EXPIRES_IN']) {
    const value = required(key);
    if (value && !DURATION.test(value)) {
      problems.push(`${key} must be a duration such as 15m or 7d`);
    }
  }

  const rounds = required('BCRYPT_SALT_ROUNDS');
  if (rounds && !isInt(rounds, 10, 15)) {
    problems.push('BCRYPT_SALT_ROUNDS must be a whole number from 10 to 15');
  }

  for (const key of [
    'ENFORCE_EMAIL_VERIFICATION',
    'ENFORCE_CONSENT',
    'ENABLE_API_DOCS',
  ]) {
    const value = str(env, key);
    if (value && !BOOLEAN.includes(value)) {
      problems.push(`${key} must be true or false`);
    }
  }

  const port = str(env, 'PORT');
  if (port && !isInt(port, 1, 65535)) {
    problems.push('PORT must be a whole number from 1 to 65535');
  }

  for (const key of ['REGISTER_IP_LIMIT', 'LOGIN_IP_LIMIT']) {
    const value = str(env, key);
    if (value && !isInt(value, 1, Number.MAX_SAFE_INTEGER)) {
      problems.push(`${key} must be a whole number above 0`);
    }
  }

  const logLevel = str(env, 'LOG_LEVEL');
  if (logLevel && !LOG_LEVELS.includes(logLevel)) {
    problems.push(`LOG_LEVEL must be one of ${LOG_LEVELS.join(', ')}`);
  }

  const appBaseUrl = production
    ? required('APP_BASE_URL')
    : str(env, 'APP_BASE_URL');
  if (appBaseUrl) {
    let url: URL | undefined;
    try {
      url = new URL(appBaseUrl);
    } catch {
      problems.push(
        'APP_BASE_URL must be a full URL such as https://example.com',
      );
    }
    if (url && production && url.protocol !== 'https:' && !localHost(url)) {
      problems.push('APP_BASE_URL must use https in production');
    }
  }

  // Email needs all three of host, user and password, or none (dev mailbox).
  const smtp = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS'].filter((k) =>
    str(env, k),
  );
  if (smtp.length > 0 && smtp.length < 3) {
    problems.push('SMTP_HOST, SMTP_USER and SMTP_PASS must be set together');
  }
  if (smtp.length === 3 && !str(env, 'MAIL_FROM')) {
    problems.push('MAIL_FROM is not set (needed when SMTP is set)');
  }
  const smtpPort = str(env, 'SMTP_PORT');
  if (smtpPort && !isInt(smtpPort, 1, 65535)) {
    problems.push('SMTP_PORT must be a whole number from 1 to 65535');
  }

  const proxySecret = str(env, 'PROXY_SHARED_SECRET');
  if (proxySecret && proxySecret.length < MIN_PROXY_SECRET) {
    problems.push(
      `PROXY_SHARED_SECRET must be at least ${MIN_PROXY_SECRET} characters`,
    );
  }

  return problems;
}

/**
 * Called first thing in main.ts: throws with every problem listed. Not wired
 * into ConfigModule's validate, which would freeze the values at boot and
 * change how settings are read while the app runs.
 */
export function validateEnv(env: Env): Env {
  if (str(env, 'NODE_ENV') === 'test') return env;
  const problems = envProblems(env);
  if (problems.length > 0) {
    throw new Error(
      `The API's settings have ${problems.length} problem(s):\n- ${problems.join('\n- ')}`,
    );
  }
  return env;
}
