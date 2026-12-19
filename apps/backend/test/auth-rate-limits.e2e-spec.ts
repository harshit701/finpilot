import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { randomUUID } from 'node:crypto';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { createInMemoryPrisma } from './support/in-memory-prisma';

const PASSWORD = 'Password1!';
const REGISTER_LIMIT = 3;
const LOGIN_LIMIT = 5;

/** Per-address limits on register and login (QA D5, Stories 1.1 and 1.2). */
describe('Auth rate limits per address (e2e)', () => {
  let app: INestApplication<App>;
  const saved = {
    register: process.env.REGISTER_IP_LIMIT,
    login: process.env.LOGIN_IP_LIMIT,
  };
  const email = () => `rate-limit-e2e-${randomUUID()}@finpilot.test`;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    process.env.REGISTER_IP_LIMIT = String(REGISTER_LIMIT);
    process.env.LOGIN_IP_LIMIT = String(LOGIN_LIMIT);
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(createInMemoryPrisma())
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
    process.env.REGISTER_IP_LIMIT = saved.register;
    process.env.LOGIN_IP_LIMIT = saved.login;
  });

  it('refuses registrations past the limit from one address', async () => {
    for (let i = 0; i < REGISTER_LIMIT; i++) {
      await http()
        .post('/api/v1/auth/register')
        .send({ email: email(), password: PASSWORD })
        .expect(201);
    }
    const res = await http()
      .post('/api/v1/auth/register')
      .send({ email: email(), password: PASSWORD })
      .expect(429);
    expect((res.body as { error: { code: string } }).error.code).toBe(
      'TOO_MANY_REQUESTS',
    );
  });

  it('refuses logins past the limit from one address, even across different emails', async () => {
    for (let i = 0; i < LOGIN_LIMIT; i++) {
      await http()
        .post('/api/v1/auth/login')
        .send({ email: email(), password: PASSWORD })
        .expect(401);
    }
    await http()
      .post('/api/v1/auth/login')
      .send({ email: email(), password: PASSWORD })
      .expect(429);
  });
});
