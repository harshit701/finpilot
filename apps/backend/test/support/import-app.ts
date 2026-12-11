/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call */
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { randomUUID } from 'node:crypto';
import { AppModule } from '../../src/app.module';
import { PrismaService } from '../../src/prisma/prisma.service';

const PASSWORD = 'Password1!x';

export interface TestUser {
  email: string;
  userId: string;
  auth: { Authorization: string };
}

/** Boots the whole app against the test database, as main.ts does. */
export async function bootApp() {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app: INestApplication<App> = moduleRef.createNestApplication();
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  await app.init();

  const prisma: any = app.get(PrismaService);
  const http = () => request(app.getHttpServer());

  async function newUser(): Promise<TestUser> {
    const email = `imp-e2e-${randomUUID()}@finpilot.test`;
    await http()
      .post('/api/v1/auth/register')
      .send({ email, password: PASSWORD })
      .expect(201);
    const res = await http()
      .post('/api/v1/auth/login')
      .send({ email, password: PASSWORD })
      .expect(201);
    const { accessToken } = res.body as { accessToken: string };
    const user = await prisma.user.findUnique({ where: { email } });
    return {
      email,
      userId: user.id as string,
      auth: { Authorization: `Bearer ${accessToken}` },
    };
  }

  /** Uploads a file buffer and returns the supertest response. */
  const upload = (user: TestUser, buf: Buffer, fileName: string) =>
    http().post('/api/v1/imports').set(user.auth).attach('file', buf, fileName);

  return { app, prisma, http, newUser, upload };
}
