import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { Matches } from 'class-validator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { EmailVerifiedGuard } from '../auth/guards/email-verified.guard';
import { RequireVerifiedEmail } from '../auth/decorators/require-verified-email.decorator';
import { CurrentUser } from '../auth/decorators/get-user.decorator';
import type { RequestUser } from '../auth/types/authenticated-user.type';
import {
  FeatureGuard,
  RequireFeature,
} from '../features/require-feature.guard';
import { LeaksService } from './leaks.service';

class HideLeakDto {
  @Matches(/^leak\.(charges|double)\.[0-9a-f]{16}$/, {
    message: 'key is not a money leaks line',
  })
  key!: string;
}

// Identity comes from the verified session only; no route accepts a user id.
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, EmailVerifiedGuard, FeatureGuard)
@RequireVerifiedEmail()
@RequireFeature('moneyLeaks')
@Controller('money-leaks')
export class LeaksController {
  constructor(private readonly leaks: LeaksService) {}

  @Get()
  list(@CurrentUser() user: RequestUser) {
    return this.leaks.list(user.id);
  }

  @Post('hidden')
  @HttpCode(204)
  async hide(@CurrentUser() user: RequestUser, @Body() dto: HideLeakDto) {
    await this.leaks.hide(user.id, dto.key);
  }
}
