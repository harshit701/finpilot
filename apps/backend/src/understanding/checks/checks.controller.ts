import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { IsString, Matches, MaxLength } from 'class-validator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { EmailVerifiedGuard } from '../../auth/guards/email-verified.guard';
import { RequireVerifiedEmail } from '../../auth/decorators/require-verified-email.decorator';
import { CurrentUser } from '../../auth/decorators/get-user.decorator';
import type { RequestUser } from '../../auth/types/authenticated-user.type';
import {
  FeatureGuard,
  RequireFeature,
} from '../../features/require-feature.guard';
import { ChecksService } from './checks.service';

const KEY = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;

class LessonParams {
  @Matches(KEY, { message: 'contentKey is not a valid content identifier' })
  contentKey!: string;
}

class AnswerDto {
  @Matches(KEY, { message: 'questionKey is not a valid question identifier' })
  questionKey!: string;

  @IsString()
  @MaxLength(40)
  choice!: string;
}

// Identity comes from the verified session only; no route accepts a user id.
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, EmailVerifiedGuard, FeatureGuard)
@RequireVerifiedEmail()
@RequireFeature('lessonChecks')
@Controller('checks')
export class ChecksController {
  constructor(private readonly checks: ChecksService) {}

  /** Questions due for review today. */
  @Get('due')
  due(@CurrentUser() user: RequestUser) {
    return this.checks.due(user.id);
  }

  /** First-time questions after a lesson. */
  @Get('lessons/:contentKey')
  forLesson(@CurrentUser() user: RequestUser, @Param() p: LessonParams) {
    return this.checks.forLesson(user.id, p.contentKey);
  }

  @Post('answers')
  answer(@CurrentUser() user: RequestUser, @Body() dto: AnswerDto) {
    return this.checks.answer(user.id, dto.questionKey, dto.choice);
  }
}
