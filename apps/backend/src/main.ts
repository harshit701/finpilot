import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ConfigService } from '@nestjs/config';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { StructuredLogger } from './observability/structured-logger';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
  });
  app.useLogger(new StructuredLogger(process.env.LOG_LEVEL));
  configureApp(app);

  await app.listen(app.get(ConfigService).get<number>('PORT', 3000));
}
bootstrap();
