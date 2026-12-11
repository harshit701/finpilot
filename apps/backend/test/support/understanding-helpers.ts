/* eslint-disable @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-return */
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { randomUUID } from 'node:crypto';
import { AppModule } from '../../src/app.module';
import { PrismaService } from '../../src/prisma/prisma.service';
import { addDays, startOfMonth, todayInIST } from '../../src/common/calendar';

export const PASSWORD = 'Password1!x';

export async function createApp() {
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
  return { app, prisma: app.get(PrismaService) };
}

export type Auth = Record<string, string>;

interface Category {
  id: string;
  name: string;
  type: 'EXPENSE' | 'INCOME';
}

export async function newUser(app: INestApplication<App>, prisma: any) {
  const http = () => request(app.getHttpServer());
  const email = `und-e2e-${randomUUID()}@finpilot.test`;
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
  const auth: Auth = { Authorization: `Bearer ${accessToken}` };
  const cats = (await http().get('/api/v1/categories').set(auth).expect(200))
    .body as { items: Category[] };
  const cat = (name: string, type: 'EXPENSE' | 'INCOME' = 'EXPENSE') =>
    cats.items.find((c) => c.name === name && c.type === type)!;
  return { userId: user.id as string, auth, cat };
}

export function addTxn(
  prisma: any,
  userId: string,
  amountMinor: number,
  date: string,
  opts: { categoryId?: string | null; direction?: string } = {},
) {
  return prisma.transaction.create({
    data: {
      userId,
      direction: opts.direction ?? 'EXPENSE',
      amountMinor: BigInt(amountMinor),
      txnDate: new Date(`${date}T00:00:00.000Z`),
      categoryId: opts.categoryId ?? null,
    },
  });
}

/** First day of the calendar month `back` months before the current one (0 = this month). */
export function monthStart(back: number): string {
  let s = startOfMonth(todayInIST());
  for (let i = 0; i < back; i++) s = startOfMonth(addDays(s, -1));
  return s;
}

export const day = (monthFirst: string, dayOfMonth: number) =>
  addDays(monthFirst, dayOfMonth - 1);
