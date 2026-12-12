import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { CompletenessModule } from '../completeness/completeness.module';
import { GoalsController } from './goals.controller';
import { GoalsService } from './goals.service';

@Module({
  imports: [PrismaModule, CompletenessModule],
  controllers: [GoalsController],
  providers: [GoalsService],
})
export class GoalsModule {}
