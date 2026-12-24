import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ConfigService } from '@nestjs/config';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { StructuredLogger } from './observability/structured-logger';
import { validateEnv } from './config/env.validation';

async function bootstrap() {
  // Read .env as ConfigModule would (it is optional), then stop before
  // anything starts if a setting is missing or malformed.
  try {
    process.loadEnvFile();
  } catch {
    // No .env file: the settings come from the environment, as on Render.
  }
  validateEnv(process.env);

  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
  });
  app.useLogger(new StructuredLogger(process.env.LOG_LEVEL));
  configureApp(app);

  await app.listen(app.get(ConfigService).get<number>('PORT', 3000));
}
bootstrap();
