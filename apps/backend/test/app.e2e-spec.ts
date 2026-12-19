import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { createInMemoryPrisma } from './support/in-memory-prisma';

describe('AppModule (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      // Never touch the real database in tests.
      .overrideProvider(PrismaService)
      .useValue(createInMemoryPrisma())
      .compile();

    app = moduleFixture.createNestApplication();
    // Mirror the production bootstrap from main.ts so the test exercises
    // the same routing surface as the real API.
    app.setGlobalPrefix('api/v1');
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('serves the health check at /api/v1/health only', async () => {
    // The old /auth/health duplicate also reported NODE_ENV; it is gone.
    await request(app.getHttpServer()).get('/api/v1/auth/health').expect(404);

    const response = await request(app.getHttpServer()).get('/api/v1/health');
    expect([200, 503]).toContain(response.status);
    expect(response.body).toEqual(
      expect.objectContaining({ status: expect.any(String) }),
    );
    expect(JSON.stringify(response.body)).not.toContain('environment');
  });
});
