import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { IsInt, Matches, Min } from 'class-validator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { EmailVerifiedGuard } from '../../auth/guards/email-verified.guard';
import { RequireVerifiedEmail } from '../../auth/decorators/require-verified-email.decorator';
import { CurrentUser } from '../../auth/decorators/get-user.decorator';
import type { RequestUser } from '../../auth/types/authenticated-user.type';
import {
  FeatureGuard,
  RequireFeature,
} from '../../features/require-feature.guard';
import { LessonsService } from './lessons.service';

class LessonFeedbackDto {
  @Matches(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/, {
    message: 'contentKey is not a valid content identifier',
  })
  contentKey!: string;

  @IsInt()
  @Min(1)
  contentVersion!: number;
}

// Identity comes from the verified session only; no route accepts a user id.
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, EmailVerifiedGuard, FeatureGuard)
@RequireVerifiedEmail()
@RequireFeature('timelyLessons')
@Controller('lessons')
export class LessonsController {
  constructor(private readonly lessons: LessonsService) {}

  /** At most one lesson per visit, chosen by the written trigger table. */
  @Get('moment')
  moment(@CurrentUser() user: RequestUser) {
    return this.lessons.moment(user.id);
  }

  /** "This helped". */
  @Post('helped')
  @HttpCode(204)
  async helped(
    @CurrentUser() user: RequestUser,
    @Body() dto: LessonFeedbackDto,
  ) {
    await this.lessons.helped(user.id, dto.contentKey, dto.contentVersion);
  }
}
