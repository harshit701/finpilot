import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { CompletenessController } from './completeness.controller';
import { CompletenessService } from './completeness.service';

@Module({
  imports: [PrismaModule],
  controllers: [CompletenessController],
  providers: [CompletenessService],
  // The dashboard injects it today; Epic 7 and Epic 8 read the same state.
  exports: [CompletenessService],
})
export class CompletenessModule {}
