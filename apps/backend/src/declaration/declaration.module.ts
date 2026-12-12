import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { DeclarationController } from './declaration.controller';
import { DeclarationService } from './declaration.service';

@Module({
  imports: [PrismaModule],
  controllers: [DeclarationController],
  providers: [DeclarationService],
  // Epic 7 and Epic 8 inject the service to read declared facts.
  exports: [DeclarationService],
})
export class DeclarationModule {}
