import {
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { Matches } from 'class-validator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { EmailVerifiedGuard } from '../../auth/guards/email-verified.guard';
import { ConsentGuard } from '../../privacy/consent.guard';
import { RequireVerifiedEmail } from '../../auth/decorators/require-verified-email.decorator';
import { CurrentUser } from '../../auth/decorators/get-user.decorator';
import type { RequestUser } from '../../auth/types/authenticated-user.type';
import { EducationService } from './education.service';

class ContentKeyParams {
  @Matches(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/, {
    message: 'contentKey is not a valid content identifier',
  })
  contentKey!: string;
}

// Identity comes from the verified session only; no route accepts a user id.
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, EmailVerifiedGuard, ConsentGuard)
@RequireVerifiedEmail()
@Controller('education')
export class EducationController {
  constructor(private readonly education: EducationService) {}

  /** The Learn listing. */
  @Get()
  list(@CurrentUser() user: RequestUser) {
    return this.education.list(user.id);
  }

  /** Deliberate retrieval of one explanation, with the person's own figures. */
  @Get(':contentKey')
  get(@CurrentUser() user: RequestUser, @Param() params: ContentKeyParams) {
    return this.education.get(user.id, params.contentKey);
  }

  /** "Stop suggesting this". The explanation stays reachable on request. */
  @Post(':contentKey/dismiss')
  @HttpCode(204)
  async dismiss(
    @CurrentUser() user: RequestUser,
    @Param() params: ContentKeyParams,
  ) {
    await this.education.dismiss(user.id, params.contentKey);
  }
}
