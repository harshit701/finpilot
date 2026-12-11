import {
  MiddlewareConsumer,
  Module,
  NestModule,
  RequestMethod,
} from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { PrismaModule } from '../prisma/prisma.module';
import { HealthController } from './health.controller';
import { RequestLoggingMiddleware } from './request-logging.middleware';
import { UnhandledErrorFilter } from './unhandled-error.filter';

/** Story 9.7: correlation ids, request logging, unhandled-error capture, health. */
@Module({
  imports: [PrismaModule],
  controllers: [HealthController],
  providers: [{ provide: APP_FILTER, useClass: UnhandledErrorFilter }],
})
export class ObservabilityModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(RequestLoggingMiddleware)
      .forRoutes({ path: '{*splat}', method: RequestMethod.ALL });
  }
}
