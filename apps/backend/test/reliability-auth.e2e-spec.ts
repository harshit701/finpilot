/* eslint-disable @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument */
import { randomUUID } from 'node:crypto';
import { JwtService } from '@nestjs/jwt';
import { useTestDatabase } from './support/test-db';
import { bootApp } from './support/import-app';
import {
  RefreshTokenAlreadyUsedError,
  SessionsService,
} from '../src/sessions/sessions.service';

const enabled = useTestDatabase();
const describeDb = enabled ? describe : describe.skip;

/**
 * The only routes a person can reach without a session. Adding a route here
 * is a decision: it goes through the R2 Auth and session checklist.
 */
const PUBLIC_ROUTES = new Set([
  'GET /api/v1/health',
  'POST /api/v1/auth/register',
  'POST /api/v1/auth/login',
  'POST /api/v1/auth/refresh',
  'POST /api/v1/auth/reset/request',
  'POST /api/v1/auth/reset/confirm',
  'POST /api/v1/auth/verify',
]);

const PASSWORD = 'Password1!x';
const VERBS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);

interface Route {
  method: string;
  path: string;
}

/** Every route Express knows about, read from the running app. */
function routesOf(app: any): Route[] {
  const express = app.getHttpAdapter().getInstance();
  const stack: any[] = (express.router ?? express._router).stack;
  const out: Route[] = [];
  for (const layer of stack) {
    if (!layer.route) continue;
    const methods = Object.keys(layer.route.methods).filter((m) =>
      VERBS.has(m.toUpperCase()),
    );
    // A catch-all (every verb on one path) is a fallback, not an endpoint.
    if (methods.length > 3) continue;
    for (const method of methods) {
      out.push({ method: method.toUpperCase(), path: layer.route.path });
    }
  }
  return out;
}

const concrete = (path: string) => path.replace(/:\w+/g, randomUUID());

/**
 * R2 Auth and session. These tests read the app's own route table, so a new
 * controller that forgets its guard fails CI without anyone writing a test
 * for it. They also cover the token checks that are easy to break quietly.
 */
describeDb('R2 auth and session (e2e)', () => {
  jest.setTimeout(120_000);
  let ctx: Awaited<ReturnType<typeof bootApp>>;
  const http = () => ctx.http();

  beforeAll(async () => {
    ctx = await bootApp();
  });
  afterAll(async () => {
    await ctx?.app.close();
  });

  async function login() {
    const email = `r2-${randomUUID()}@finpilot.test`;
    await http()
      .post('/api/v1/auth/register')
      .send({ email, password: PASSWORD })
      .expect(201);
    const res = await http()
      .post('/api/v1/auth/login')
      .send({ email, password: PASSWORD })
      .expect(200);
    return {
      email,
      accessToken: res.body.accessToken as string,
      refreshToken: res.body.refreshToken as string,
      body: res.body,
    };
  }

  describe('every route needs a session unless it is on the public list', () => {
    it('finds the app routes (guards against a check that silently sees nothing)', () => {
      const routes = routesOf(ctx.app);
      expect(routes.length).toBeGreaterThan(30);
      const names = new Set(routes.map((r) => `${r.method} ${r.path}`));
      for (const pub of PUBLIC_ROUTES) expect(names).toContain(pub);
    });

    it('answers 401 in the standard error envelope on every private route without a token', async () => {
      const leaks: string[] = [];
      for (const r of routesOf(ctx.app)) {
        const name = `${r.method} ${r.path}`;
        if (PUBLIC_ROUTES.has(name) || r.path.includes('/docs')) continue;
        const res = await (http() as any)
          [r.method.toLowerCase()](concrete(r.path))
          .send({});
        if (res.status !== 401 || typeof res.body?.error?.code !== 'string') {
          leaks.push(`${name} -> ${res.status}`);
        }
      }
      expect(leaks).toEqual([]);
    });

    it('also refuses a forged, expired or unsigned token on every private route', async () => {
      const { accessToken } = await login();
      const payload = new JwtService({}).decode(accessToken);
      const claims = { ...payload };
      delete claims.exp;
      delete claims.iat;
      const now = Math.floor(Date.now() / 1000);
      const wrongSecret = new JwtService({}).sign(claims, {
        secret: 'not-the-real-secret',
        expiresIn: '15m',
      });
      const expired = new JwtService({}).sign(
        { ...claims, iat: now - 3600, exp: now - 60 },
        { secret: process.env.JWT_ACCESS_SECRET },
      );
      const b64 = (o: object) =>
        Buffer.from(JSON.stringify(o)).toString('base64url');
      const unsigned = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ ...claims, exp: now + 600 })}.`;

      const leaks: string[] = [];
      for (const r of routesOf(ctx.app)) {
        const name = `${r.method} ${r.path}`;
        if (PUBLIC_ROUTES.has(name) || r.path.includes('/docs')) continue;
        for (const [label, token] of [
          ['wrong secret', wrongSecret],
          ['expired', expired],
          ['alg none', unsigned],
        ]) {
          const res = await (http() as any)
            [r.method.toLowerCase()](concrete(r.path))
            .set('Authorization', `Bearer ${token}`)
            .send({});
          if (res.status !== 401)
            leaks.push(`${name} (${label}) -> ${res.status}`);
        }
      }
      expect(leaks).toEqual([]);
    });
  });

  describe('access ends when the account ends', () => {
    it('rejects the access token straight after the account is deleted', async () => {
      const { accessToken } = await login();
      const auth = { Authorization: `Bearer ${accessToken}` };
      await http().get('/api/v1/users/me').set(auth).expect(200);
      await http()
        .delete('/api/v1/users/me')
        .set(auth)
        .send({ confirmation: 'DELETE' })
        .expect((r) => expect([200, 204]).toContain(r.status));
      await http().get('/api/v1/users/me').set(auth).expect(401);
      await http().get('/api/v1/transactions').set(auth).expect(401);
    });
  });

  describe('one refresh token gives at most one new token (QA re-test)', () => {
    it('a second rotation of a row that was read before the first one committed is refused', async () => {
      const { refreshToken } = await login();
      const sessions = ctx.app.get(SessionsService);
      // Both requests of a race read the row before either rotates it.
      const seenByA = await sessions.findByRawToken(refreshToken);
      const seenByB = await sessions.findByRawToken(refreshToken);
      expect(seenByA?.replacedById).toBeNull();

      const jwt = new JwtService();
      const token = () =>
        jwt.sign({ n: randomUUID() }, { secret: 'test-only', expiresIn: '1h' });

      const first = await sessions.rotate(seenByA!, seenByA!.userId, token());
      await expect(
        sessions.rotate(seenByB!, seenByB!.userId, token()),
      ).rejects.toBeInstanceOf(RefreshTokenAlreadyUsedError);

      // The losing rotation left no extra live row behind.
      const live = await ctx.prisma.session.count({
        where: {
          familyId: seenByA!.familyId,
          replacedById: null,
          revokedAt: null,
        },
      });
      expect(live).toBe(1);
      expect(first.familyId).toBe(seenByA!.familyId);
    });

    it('two refreshes with one token at once never both succeed', async () => {
      const { refreshToken } = await login();
      const send = () =>
        http()
          .post('/api/v1/auth/refresh')
          .send({ refresh_token: refreshToken });
      const results = await Promise.all([send(), send(), send()]);
      expect(
        results.filter((r) => r.status === 200).length,
      ).toBeLessThanOrEqual(1);
    });
  });

  describe('nothing extra goes in, nothing secret comes out', () => {
    it('refuses identity and privilege fields in request bodies', async () => {
      await http()
        .post('/api/v1/auth/register')
        .send({
          email: `r2-${randomUUID()}@finpilot.test`,
          password: PASSWORD,
          role: 'ADMIN',
          isAdmin: true,
        })
        .expect(400);

      const { accessToken } = await login();
      const auth = { Authorization: `Bearer ${accessToken}` };
      await http()
        .patch('/api/v1/users/me')
        .set(auth)
        .send({ id: randomUUID(), firstName: 'Mallory' })
        .expect(400);
      await http()
        .post('/api/v1/transactions')
        .set(auth)
        .send({
          amountMinor: 100,
          direction: 'EXPENSE',
          userId: randomUUID(),
          clientRequestId: randomUUID(),
        })
        .expect(400);
    });

    it('never returns a password, hash or stored token in a response', async () => {
      const { accessToken, body } = await login();
      const auth = { Authorization: `Bearer ${accessToken}` };
      const me = await http().get('/api/v1/users/me').set(auth).expect(200);
      const authMe = await http().get('/api/v1/auth/me').set(auth).expect(200);
      const exported = await http()
        .get('/api/v1/users/me/export?format=json')
        .set(auth)
        .expect(200);
      for (const payload of [body, me.body, authMe.body, exported.body]) {
        const text = JSON.stringify(payload);
        expect(text).not.toContain(PASSWORD);
        expect(text).not.toMatch(
          /passwordHash|password_hash|tokenHash|token_hash|\$2[aby]\$/,
        );
      }
    });
  });
});
