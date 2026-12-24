/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
import { frames, redact, redactText, REDACTED } from './redact';
import { StructuredLogger } from './structured-logger';
import { runWithRequestContext } from './request-context';

const JWT =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';

describe('redaction (Story 9.7)', () => {
  it('removes tokens, bearer headers, passwords and emailed links from text', () => {
    const lines = [
      `Authorization: Bearer ${JWT}`,
      `refresh_token=abc123def456 more`,
      `{"password":"hunter2hunter2"}`,
      'password=hunter2',
      'Use this link: https://app.example.com/reset-password?token=zzz999 now',
      `jwt ${JWT}`,
      'sent to someone@example.com',
    ];
    for (const line of lines) {
      const out = redactText(line);
      expect(out).not.toMatch(
        /hunter2|abc123def456|zzz999|someone@example\.com/,
      );
      expect(out).not.toContain(JWT);
    }
    expect(redactText('Subject: "Reset your FinPilot password"')).toContain(
      'Reset your FinPilot password',
    );
  });

  it('replaces secret and record values by key, at any depth', () => {
    const out = redact({
      userId: 'u1',
      password: 'p',
      nested: { accessToken: 'a', refresh_token: 'r', resetLink: 'l' },
      amountMinor: 1234500,
      targetAmountMinor: 9900,
      note: 'dinner with Asha',
      email: 'a@b.co',
      list: [{ authorization: 'Bearer x' }],
    }) as Record<string, any>;
    expect(out.userId).toBe('u1');
    expect(out.password).toBe(REDACTED);
    expect(out.nested).toEqual({
      accessToken: REDACTED,
      refresh_token: REDACTED,
      resetLink: REDACTED,
    });
    expect(out.amountMinor).toBe(REDACTED);
    expect(out.targetAmountMinor).toBe(REDACTED);
    expect(out.note).toBe(REDACTED);
    expect(out.email).toBe(REDACTED);
    expect(out.list[0].authorization).toBe(REDACTED);
  });

  it('keeps only call frames from a stack, never its message', () => {
    const f = frames(
      'PrismaClientKnownRequestError: duplicate key value (amount=123456, email=a@b.co)\n    at foo (file.ts:1:1)\n    at bar (file.ts:2:2)',
    );
    expect(f).toEqual(['at foo (file.ts:1:1)', 'at bar (file.ts:2:2)']);
  });
});

describe('StructuredLogger (Story 9.7)', () => {
  const capture = (level = 'debug') => {
    const lines: string[] = [];
    return { logger: new StructuredLogger(level, (l) => lines.push(l)), lines };
  };

  it('writes one parseable JSON object per line with level, context and time', () => {
    const { logger, lines } = capture();
    logger.log('hello', 'Ctx');
    const parsed = JSON.parse(lines[0]);
    expect(parsed).toMatchObject({
      level: 'log',
      context: 'Ctx',
      msg: 'hello',
    });
    expect(Date.parse(parsed.ts)).not.toBeNaN();
  });

  it('carries the correlation id of the request it runs inside', () => {
    const { logger, lines } = capture();
    runWithRequestContext({ requestId: 'req-12345678' }, () => {
      logger.log('inside', 'A');
      logger.warn({ event: 'x' }, 'B');
    });
    logger.log('outside', 'A');
    expect(JSON.parse(lines[0]).requestId).toBe('req-12345678');
    expect(JSON.parse(lines[1]).requestId).toBe('req-12345678');
    expect(JSON.parse(lines[2]).requestId).toBeUndefined();
  });

  it('never writes a credential, token or link', () => {
    const { logger, lines } = capture();
    logger.log(`login ok Bearer ${JWT}`, 'Auth');
    logger.log({ password: 'hunter2', token: 'tok' }, 'Auth');
    logger.error('failed', `Error: boom hunter2\n    at x (y.ts:1:1)`, 'Auth');
    logger.warn(
      'email: https://x.test/reset-password?token=SECRETVALUE',
      'Mail',
    );
    const all = lines.join('\n');
    expect(all).not.toMatch(/hunter2|SECRETVALUE|"tok"/);
    expect(all).not.toContain(JWT);
    for (const l of lines) expect(() => JSON.parse(l)).not.toThrow();
  });

  it('drops lines below the configured level so production is not drowned', () => {
    const { logger, lines } = capture('warn');
    logger.debug('d');
    logger.verbose('v');
    logger.log('l');
    logger.warn('w');
    logger.error('e');
    expect(lines.map((l) => JSON.parse(l).level)).toEqual(['warn', 'error']);
  });

  it('reads LOG_LEVEL=info as log, the level render.yaml sets', () => {
    const { logger, lines } = capture('info');
    logger.debug('d');
    logger.log('l');
    logger.warn('w');
    expect(lines.map((l) => JSON.parse(l).level)).toEqual(['log', 'warn']);
  });
});
