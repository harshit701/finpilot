import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { LeaksController } from './leaks.controller';
import { LeaksService } from './leaks.service';

/** Story 12.4: money leaks, stated as facts. */
@Module({
  imports: [PrismaModule],
  controllers: [LeaksController],
  providers: [LeaksService],
})
export class LeaksModule {}
