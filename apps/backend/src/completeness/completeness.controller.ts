import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { EmailVerifiedGuard } from '../auth/guards/email-verified.guard';
import { ConsentGuard } from '../privacy/consent.guard';
import { RequireVerifiedEmail } from '../auth/decorators/require-verified-email.decorator';
import { CurrentUser } from '../auth/decorators/get-user.decorator';
import type { RequestUser } from '../auth/types/authenticated-user.type';
import { DashboardQueryDto } from '../dashboard/dto/dashboard.dto';
import { CompletenessService } from './completeness.service';

// Identity comes from the verified session only; no route accepts a user id.
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, EmailVerifiedGuard, ConsentGuard)
@RequireVerifiedEmail()
@Controller('completeness')
export class CompletenessController {
  constructor(private readonly completeness: CompletenessService) {}

  @Get()
  get(@CurrentUser() user: RequestUser, @Query() query: DashboardQueryDto) {
    return this.completeness.get(user.id, query.period, query.anchor);
  }

  /** Hide the note for one period; it is not shown again for that period. */
  @Post('dismiss')
  @HttpCode(200)
  dismiss(@CurrentUser() user: RequestUser, @Body() body: DashboardQueryDto) {
    return this.completeness.dismiss(user.id, body.period, body.anchor);
  }
}
