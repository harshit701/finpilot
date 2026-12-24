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
import { IsString, Matches, MaxLength } from 'class-validator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { EmailVerifiedGuard } from '../../auth/guards/email-verified.guard';
import { ConsentGuard } from '../../privacy/consent.guard';
import { RequireVerifiedEmail } from '../../auth/decorators/require-verified-email.decorator';
import { CurrentUser } from '../../auth/decorators/get-user.decorator';
import type { RequestUser } from '../../auth/types/authenticated-user.type';
import { DashboardQueryDto } from '../../dashboard/dto/dashboard.dto';
import { ObservationsService } from './observations.service';
import { RULE_PRIORITY } from './types';

export class DismissObservationDto {
  /** Rule name followed by the subject and period it was about, e.g. category_shift:<id>:month:2026-12-01. */
  @IsString()
  @MaxLength(160)
  @Matches(new RegExp(`^(${RULE_PRIORITY.join('|')})(:[A-Za-z0-9_-]+){1,5}$`), {
    message: 'observationKey is not a valid observation identifier',
  })
  observationKey!: string;
}

// Identity comes from the verified session only; no route accepts a user id.
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, EmailVerifiedGuard, ConsentGuard)
@RequireVerifiedEmail()
@Controller('observations')
export class ObservationsController {
  constructor(private readonly observations: ObservationsService) {}

  /** At most one or two observations about the period being looked at; often none. */
  @Get()
  list(@CurrentUser() user: RequestUser, @Query() query: DashboardQueryDto) {
    return this.observations.list(user.id, query.period, query.anchor);
  }

  @Post('dismissals')
  @HttpCode(204)
  async dismiss(
    @CurrentUser() user: RequestUser,
    @Body() dto: DismissObservationDto,
  ) {
    await this.observations.dismiss(user.id, dto.observationKey);
  }
}
