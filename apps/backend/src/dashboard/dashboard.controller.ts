import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { EmailVerifiedGuard } from '../auth/guards/email-verified.guard';
import { ConsentGuard } from '../privacy/consent.guard';
import { RequireVerifiedEmail } from '../auth/decorators/require-verified-email.decorator';
import { CurrentUser } from '../auth/decorators/get-user.decorator';
import type { RequestUser } from '../auth/types/authenticated-user.type';
import { DashboardService } from './dashboard.service';
import { DashboardQueryDto } from './dto/dashboard.dto';

// Identity comes from the verified session only; no route accepts a user id.
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, EmailVerifiedGuard, ConsentGuard)
@RequireVerifiedEmail()
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get()
  get(@CurrentUser() user: RequestUser, @Query() query: DashboardQueryDto) {
    return this.dashboard.get(user.id, query.period, query.anchor);
  }
}
