import {
  Body,
  Controller,
  Delete,
  Get,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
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
import { MerchantsService } from './merchants.service';
import {
  ForgetMerchantDto,
  MerchantSuggestionQueryDto,
  RememberMerchantDto,
} from './dto/merchant.dto';

// Identity comes from the verified session only; no route accepts a user id.
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, EmailVerifiedGuard, FeatureGuard)
@RequireVerifiedEmail()
@RequireFeature('merchantMemory')
@Controller('merchants')
export class MerchantsController {
  constructor(private readonly merchants: MerchantsService) {}

  /** The remembered category for typed text, as a suggestion only (R4). */
  @Get('suggestion')
  suggestion(
    @CurrentUser() user: RequestUser,
    @Query() q: MerchantSuggestionQueryDto,
  ) {
    return this.merchants.suggest(user.id, q.text, q.direction);
  }

  /** "Use this category for this merchant from now on": the person's yes. */
  @Put('memory')
  remember(@CurrentUser() user: RequestUser, @Body() dto: RememberMerchantDto) {
    return this.merchants.remember(
      user.id,
      dto.merchantKey,
      dto.direction,
      dto.categoryId,
    );
  }

  @Delete('memory')
  forget(@CurrentUser() user: RequestUser, @Body() dto: ForgetMerchantDto) {
    return this.merchants.forget(user.id, dto.merchantKey, dto.direction);
  }
}
