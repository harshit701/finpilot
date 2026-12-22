import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { CompletenessModule } from '../completeness/completeness.module';
import { GoalsController } from './goals.controller';
import { GoalsService } from './goals.service';
import { WhatIfController } from './what-if.controller';

@Module({
  imports: [PrismaModule, CompletenessModule],
  controllers: [GoalsController, WhatIfController],
  providers: [GoalsService],
})
export class GoalsModule {}
