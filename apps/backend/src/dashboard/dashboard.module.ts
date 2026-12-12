import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { UnderstandingModule } from '../understanding/understanding.module';
import { CompletenessModule } from '../completeness/completeness.module';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';

@Module({
  imports: [PrismaModule, UnderstandingModule, CompletenessModule],
  controllers: [DashboardController],
  providers: [DashboardService],
})
export class DashboardModule {}
