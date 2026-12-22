import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { UsersModule } from './users/users.module';
import { PrivacyModule } from './privacy/privacy.module';
import { CategoriesModule } from './categories/categories.module';
import { TransactionsModule } from './transactions/transactions.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { ImportsModule } from './imports/imports.module';
import { UnderstandingModule } from './understanding/understanding.module';
import { DeclarationModule } from './declaration/declaration.module';
import { CompletenessModule } from './completeness/completeness.module';
import { GoalsModule } from './goals/goals.module';
import { ObservabilityModule } from './observability/observability.module';
import { FeaturesModule } from './features/features.module';
import { MerchantsModule } from './merchants/merchants.module';
import { LeaksModule } from './leaks/leaks.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ThrottlerModule.forRoot([
      {
        name: 'default',
        ttl: 60_000,
        limit: 4,
      },
    ]),
    FeaturesModule,
    AuthModule,
    UsersModule,
    PrivacyModule,
    CategoriesModule,
    TransactionsModule,
    DashboardModule,
    ImportsModule,
    UnderstandingModule,
    DeclarationModule,
    CompletenessModule,
    GoalsModule,
    ObservabilityModule,
    MerchantsModule,
    LeaksModule,
  ],
  controllers: [],
  providers: [],
})
export class AppModule {}
