import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { ImportsController } from './imports.controller';
import { ImportsService } from './imports.service';
import { ImportRowsService } from './imports-rows.service';
import { ImportsCommitService } from './imports-commit.service';

@Module({
  imports: [PrismaModule],
  controllers: [ImportsController],
  providers: [ImportsService, ImportRowsService, ImportsCommitService],
})
export class ImportsModule {}
