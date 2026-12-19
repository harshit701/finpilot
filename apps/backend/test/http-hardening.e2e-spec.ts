import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/prisma/prisma.service';
import { createInMemoryPrisma } from './support/in-memory-prisma';

/** QA D9, D11 and D12: the app as main.ts configures it. */
describe('HTTP hardening (e2e)', () => {
  async function boot(env: Record<string, string | undefined>) {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(createInMemoryPrisma())
      .compile();
    const app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app, env);
    await app.init();
    return app;
  }

  describe('in production', () => {
    let app: NestExpressApplication;
    beforeAll(async () => {
      app = await boot({ NODE_ENV: 'production' });
    });
    afterAll(async () => {
      await app.close();
    });

    it('does not serve the API docs (D11)', async () => {
      await request(app.getHttpServer()).get('/api/v1/docs').expect(404);
    });

    it('sends security headers and does not advertise Express (D12)', async () => {
      // The in-memory database cannot answer the health probe, so this may
      // be 503; the headers are what is checked here.
      const res = await request(app.getHttpServer())
        .get('/api/v1/health')
        .expect((r) => expect([200, 503]).toContain(r.status));
      expect(res.headers['x-powered-by']).toBeUndefined();
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-frame-options']).toBe('DENY');
      expect(res.headers['content-security-policy']).toContain(
        "frame-ancestors 'none'",
      );
      expect(res.headers['strict-transport-security']).toBeDefined();
    });

    it('answers an oversized JSON body with 413 in the error envelope (D9)', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('Content-Type', 'application/json')
        .send(JSON.stringify({ email: 'x'.repeat(2 * 1024 * 1024) }))
        .expect(413);
      expect(res.body).toEqual({
        error: {
          code: 'PAYLOAD_TOO_LARGE',
          message: expect.any(String) as string,
        },
      });
    });

    it('answers malformed JSON with 400 in the error envelope', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('Content-Type', 'application/json')
        .send('{"email": ')
        .expect(400);
      expect((res.body as { error: { code: string } }).error.code).toBe(
        'BAD_REQUEST',
      );
    });
  });

  it('serves the API docs during development', async () => {
    const app = await boot({ NODE_ENV: 'development' });
    try {
      await request(app.getHttpServer()).get('/api/v1/docs').expect(200);
    } finally {
      await app.close();
    }
  });
});
