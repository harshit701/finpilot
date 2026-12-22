import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { EmailVerifiedGuard } from '../auth/guards/email-verified.guard';
import { RequireVerifiedEmail } from '../auth/decorators/require-verified-email.decorator';
import { CurrentUser } from '../auth/decorators/get-user.decorator';
import type { RequestUser } from '../auth/types/authenticated-user.type';
import {
  FeatureGuard,
  RequireFeature,
} from '../features/require-feature.guard';
import { GoalsService } from './goals.service';
import { WhatIfQueryDto } from './dto/goal.dto';

// A GET, so it can never write anything (Story 12.5: never saved).
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, EmailVerifiedGuard, FeatureGuard)
@RequireVerifiedEmail()
@RequireFeature('whatIf')
@Controller('what-if')
export class WhatIfController {
  constructor(private readonly goals: GoalsService) {}

  @Get()
  whatIf(@CurrentUser() user: RequestUser, @Query() q: WhatIfQueryDto) {
    return this.goals.whatIf(user.id, q);
  }
}
