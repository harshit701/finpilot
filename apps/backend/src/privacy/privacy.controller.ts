import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard, seconds } from '@nestjs/throttler';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/get-user.decorator';
import type { RequestUser } from '../auth/types/authenticated-user.type';
import { todayInIST } from '../common/calendar';
import { PrivacyService } from './privacy.service';
import {
  AcceptConsentDto,
  DeleteAccountDto,
  ExportQueryDto,
} from './dto/privacy.dto';

// Account routes: reachable even before email verification, like the rest of
// /users/me. Identity comes from the verified session only; no route accepts
// a user id, so a person can only ever read, export or delete their own data.
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard)
@Controller('users/me')
export class PrivacyController {
  constructor(private readonly privacy: PrivacyService) {}

  @Get('consent')
  consent(@CurrentUser() user: RequestUser) {
    return this.privacy.consentStatus(user.id);
  }

  @HttpCode(200)
  @Post('consent')
  accept(@CurrentUser() user: RequestUser, @Body() dto: AcceptConsentDto) {
    return this.privacy.acceptConsent(user.id, dto.version);
  }

  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: seconds(60 * 15) } })
  @Get('export')
  async export(
    @CurrentUser() user: RequestUser,
    @Query() query: ExportQueryDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const stamp = todayInIST();
    if (query.format === 'csv') {
      res.set({
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="finpilot-entries-${stamp}.csv"`,
        'Cache-Control': 'no-store',
      });
      return this.privacy.exportCsv(user.id);
    }
    res.set({
      'Content-Disposition': `attachment; filename="finpilot-data-${stamp}.json"`,
      'Cache-Control': 'no-store',
    });
    return this.privacy.exportJson(user.id);
  }

  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: seconds(60 * 15) } })
  @Delete()
  remove(@CurrentUser() user: RequestUser, @Body() dto: DeleteAccountDto) {
    return this.privacy.deleteAccount(user.id, dto.confirmation);
  }
}
