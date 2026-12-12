import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AuthTokensService } from './auth-tokens.service';

@Module({
  imports: [PrismaModule],
  providers: [AuthTokensService],
  exports: [AuthTokensService],
})
export class TokensModule {}
