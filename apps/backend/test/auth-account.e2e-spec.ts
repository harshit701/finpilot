import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { randomUUID } from 'node:crypto';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { MailService } from '../src/mail/mail.service';
import { createInMemoryPrisma } from './support/in-memory-prisma';

const PASSWORD = 'Password1!x';
const NEW_PASSWORD = 'NewPassword2!y';

interface Outbox {
  verification: { to: string; token: string }[];
  reset: { to: string; token: string }[];
  changed: string[];
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

describe('Account lifecycle — reset, verification, profile (e2e)', () => {
  let app: INestApplication<App>;
  const outbox: Outbox = { verification: [], reset: [], changed: [] };

  const email = () => `account-e2e-${randomUUID()}@finpilot.test`;
  const last = <T>(items: T[]) => items[items.length - 1];

  async function registerAndLogin(address: string) {
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email: address, password: PASSWORD })
      .expect(201);
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: address, password: PASSWORD })
      .expect(200);
    return res.body as { accessToken: string; refreshToken: string };
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(createInMemoryPrisma())
      .overrideProvider(MailService)
      .useValue({
        sendVerificationEmail: (to: string, token: string) => {
          outbox.verification.push({ to, token });
          return Promise.resolve();
        },
        sendPasswordResetEmail: (to: string, token: string) => {
          outbox.reset.push({ to, token });
          return Promise.resolve();
        },
        sendPasswordChangedEmail: (to: string) => {
          outbox.changed.push(to);
          return Promise.resolve();
        },
      })
      .compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  describe('email verification', () => {
    it('sends a link on registration and verifies once, idempotently', async () => {
      const address = email();
      const { accessToken } = await registerAndLogin(address);
      await settle();
      const sent = outbox.verification.find((m) => m.to === address)!;
      expect(sent).toBeDefined();

      await request(app.getHttpServer())
        .post('/api/v1/auth/verify')
        .send({ token: sent.token })
        .expect(201);
      await request(app.getHttpServer())
        .post('/api/v1/auth/verify')
        .send({ token: sent.token })
        .expect(201);

      const me = await request(app.getHttpServer())
        .get('/api/v1/users/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);
      expect(
        (me.body as { user: { isEmailVerified: boolean } }).user
          .isEmailVerified,
      ).toBe(true);
    });

    it('rejects an unknown token with a recoverable message', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/verify')
        .send({ token: 'not-a-real-token' })
        .expect(400);
      expect(
        (res.body as { error: { message: string } }).error.message,
      ).toMatch(/Request a new one/);
    });

    it('resend invalidates the previous link', async () => {
      const address = email();
      const { accessToken } = await registerAndLogin(address);
      await settle();
      const first = outbox.verification.find((m) => m.to === address)!;

      await request(app.getHttpServer())
        .post('/api/v1/auth/verify/resend')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(201);
      await settle();
      const second = last(outbox.verification.filter((m) => m.to === address));
      expect(second.token).not.toBe(first.token);

      await request(app.getHttpServer())
        .post('/api/v1/auth/verify')
        .send({ token: first.token })
        .expect(400);
      await request(app.getHttpServer())
        .post('/api/v1/auth/verify')
        .send({ token: second.token })
        .expect(201);
    });

    it('requires a session to resend', () =>
      request(app.getHttpServer())
        .post('/api/v1/auth/verify/resend')
        .expect(401));

    it('rate-limits resend per account', async () => {
      const { accessToken } = await registerAndLogin(email());
      const codes: number[] = [];
      for (let i = 0; i < 5; i++) {
        const res = await request(app.getHttpServer())
          .post('/api/v1/auth/verify/resend')
          .set('Authorization', `Bearer ${accessToken}`);
        codes.push(res.status);
      }
      expect(codes).toContain(429);
    });
  });

  describe('password reset', () => {
    it('answers identically for known and unknown addresses', async () => {
      const known = email();
      await registerAndLogin(known);
      const a = await request(app.getHttpServer())
        .post('/api/v1/auth/reset/request')
        .send({ email: known })
        .expect(201);
      const b = await request(app.getHttpServer())
        .post('/api/v1/auth/reset/request')
        .send({ email: email() })
        .expect(201);
      await settle();

      expect(a.body).toEqual(b.body);
      expect(outbox.reset.filter((m) => m.to === known)).toHaveLength(1);
    });

    it('resets once, revokes every session, and notifies the owner', async () => {
      const address = email();
      const { refreshToken, accessToken } = await registerAndLogin(address);
      await request(app.getHttpServer())
        .post('/api/v1/auth/reset/request')
        .send({ email: address })
        .expect(201);
      await settle();
      const { token } = last(outbox.reset.filter((m) => m.to === address));

      await request(app.getHttpServer())
        .post('/api/v1/auth/reset/confirm')
        .send({ token, password: PASSWORD })
        .expect(400); // same as current password

      await request(app.getHttpServer())
        .post('/api/v1/auth/reset/confirm')
        .send({ token, password: NEW_PASSWORD })
        .expect(201);
      await settle();
      expect(outbox.changed).toContain(address);

      await request(app.getHttpServer())
        .post('/api/v1/auth/reset/confirm')
        .send({ token, password: 'AnotherPass3!z' })
        .expect(400); // single use

      await request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .send({ refresh_token: refreshToken })
        .expect(401);
      // The access token from before the reset stops at once (QA D1).
      await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(401);
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: address, password: PASSWORD })
        .expect(401);
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: address, password: NEW_PASSWORD })
        .expect(200);
    });

    it('only the newest link works', async () => {
      const address = email();
      await registerAndLogin(address);
      await request(app.getHttpServer())
        .post('/api/v1/auth/reset/request')
        .send({ email: address });
      await settle();
      const older = last(outbox.reset.filter((m) => m.to === address));
      await request(app.getHttpServer())
        .post('/api/v1/auth/reset/request')
        .send({ email: address });
      await settle();
      const newer = last(outbox.reset.filter((m) => m.to === address));

      await request(app.getHttpServer())
        .post('/api/v1/auth/reset/confirm')
        .send({ token: older.token, password: NEW_PASSWORD })
        .expect(400);
      await request(app.getHttpServer())
        .post('/api/v1/auth/reset/confirm')
        .send({ token: newer.token, password: NEW_PASSWORD })
        .expect(201);
    });

    it('applies the registration password rules', () =>
      request(app.getHttpServer())
        .post('/api/v1/auth/reset/confirm')
        .send({ token: 'x', password: 'short' })
        .expect(400));

    it('rate-limits requests per address', async () => {
      const address = email();
      await registerAndLogin(address);
      const codes: number[] = [];
      for (let i = 0; i < 5; i++) {
        const res = await request(app.getHttpServer())
          .post('/api/v1/auth/reset/request')
          .send({ email: address });
        codes.push(res.status);
      }
      expect(codes).toContain(429);
    });
  });

  describe('verification enforcement flag (Story 1.8)', () => {
    afterEach(() => {
      delete process.env.ENFORCE_EMAIL_VERIFICATION;
    });

    it('with enforcement off, an unverified user is not blocked', async () => {
      const { accessToken } = await registerAndLogin(email());
      const res = await request(app.getHttpServer())
        .get('/api/v1/categories')
        .set('Authorization', `Bearer ${accessToken}`);
      expect(res.status).not.toBe(403);
    });

    it('with enforcement on, data routes are blocked but account routes stay reachable', async () => {
      const { accessToken, refreshToken } = await registerAndLogin(email());
      process.env.ENFORCE_EMAIL_VERIFICATION = 'true';
      const auth = { Authorization: `Bearer ${accessToken}` };

      await request(app.getHttpServer())
        .get('/api/v1/categories')
        .set(auth)
        .expect(403);

      // Always retained: see the profile, resend the link, change the address, log out.
      await request(app.getHttpServer())
        .get('/api/v1/users/me')
        .set(auth)
        .expect(200);
      await request(app.getHttpServer())
        .patch('/api/v1/users/me')
        .set(auth)
        .send({ dependants: 1 })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/v1/auth/verify/resend')
        .set(auth)
        .expect(201);
      await request(app.getHttpServer())
        .post('/api/v1/auth/logout')
        .set(auth)
        .expect(200);
      expect(refreshToken).toBeDefined();
    });
  });

  describe('profile', () => {
    it('requires authentication', () =>
      request(app.getHttpServer()).get('/api/v1/users/me').expect(401));

    it('saves income as integer paise and distinguishes zero dependants from unset', async () => {
      const { accessToken } = await registerAndLogin(email());
      const auth = { Authorization: `Bearer ${accessToken}` };

      const empty = await request(app.getHttpServer())
        .get('/api/v1/users/me')
        .set(auth)
        .expect(200);
      expect(
        (empty.body as { user: { dependants: null } }).user.dependants,
      ).toBeNull();

      const res = await request(app.getHttpServer())
        .patch('/api/v1/users/me')
        .set(auth)
        .send({
          monthlyIncomeMinor: 6_000_050,
          incomeRegularity: 'IRREGULAR',
          dependants: 0,
        })
        .expect(200);
      expect(res.body).toMatchObject({
        user: {
          monthlyIncomeMinor: 6_000_050,
          incomeRegularity: 'IRREGULAR',
          dependants: 0,
        },
      });

      const cleared = await request(app.getHttpServer())
        .patch('/api/v1/users/me')
        .set(auth)
        .send({ monthlyIncomeMinor: null })
        .expect(200);
      expect(cleared.body).toMatchObject({
        user: { monthlyIncomeMinor: null, dependants: 0 },
      });
    });

    it.each([
      { monthlyIncomeMinor: 60000.5 },
      { monthlyIncomeMinor: -1 },
      { dependants: 21 },
      { incomeRegularity: 'SOMETIMES' },
      { role: 'admin' },
      { id: 'someone-else' },
    ])('rejects invalid or non-whitelisted input %j', async (body) => {
      const { accessToken } = await registerAndLogin(email());
      await request(app.getHttpServer())
        .patch('/api/v1/users/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .send(body)
        .expect(400);
    });

    it('changing email needs the current password, resets verification and sends a new link', async () => {
      const address = email();
      const { accessToken } = await registerAndLogin(address);
      const auth = { Authorization: `Bearer ${accessToken}` };
      await settle();
      const first = outbox.verification.find((m) => m.to === address)!;
      await request(app.getHttpServer())
        .post('/api/v1/auth/verify')
        .send({ token: first.token })
        .expect(201);

      const target = email();
      await request(app.getHttpServer())
        .patch('/api/v1/users/me')
        .set(auth)
        .send({ email: target })
        .expect(400);
      await request(app.getHttpServer())
        .patch('/api/v1/users/me')
        .set(auth)
        .send({ email: target, currentPassword: 'wrong-Password1!' })
        .expect(401);

      const res = await request(app.getHttpServer())
        .patch('/api/v1/users/me')
        .set(auth)
        .send({ email: target, currentPassword: PASSWORD })
        .expect(200);
      expect(res.body).toMatchObject({
        user: { email: target, isEmailVerified: false },
      });
      await settle();
      expect(outbox.verification.some((m) => m.to === target)).toBe(true);
    });

    it('rejects an email that already belongs to another account', async () => {
      const other = email();
      await registerAndLogin(other);
      const { accessToken } = await registerAndLogin(email());

      await request(app.getHttpServer())
        .patch('/api/v1/users/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ email: other, currentPassword: PASSWORD })
        .expect(409);
    });

    it("one user's session never reads or changes another's profile", async () => {
      const a = await registerAndLogin(email());
      const addressB = email();
      const b = await registerAndLogin(addressB);

      await request(app.getHttpServer())
        .patch('/api/v1/users/me')
        .set('Authorization', `Bearer ${a.accessToken}`)
        .send({ dependants: 3 })
        .expect(200);

      const meB = await request(app.getHttpServer())
        .get('/api/v1/users/me')
        .set('Authorization', `Bearer ${b.accessToken}`)
        .expect(200);
      expect(meB.body).toMatchObject({
        user: { email: addressB, dependants: null },
      });
    });
  });
});
