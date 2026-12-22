import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { EmailVerifiedGuard } from '../../auth/guards/email-verified.guard';
import { RequireVerifiedEmail } from '../../auth/decorators/require-verified-email.decorator';
import { CurrentUser } from '../../auth/decorators/get-user.decorator';
import type { RequestUser } from '../../auth/types/authenticated-user.type';
import {
  FeatureGuard,
  RequireFeature,
} from '../../features/require-feature.guard';
import { DecoderService } from './decoder.service';

// Identity comes from the verified session only; no route accepts a user id.
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, EmailVerifiedGuard, FeatureGuard)
@RequireVerifiedEmail()
@RequireFeature('statementDecoder')
@Controller('decoder')
export class DecoderController {
  constructor(private readonly decoder: DecoderService) {}

  /** "What does this mean?" for one entry's statement codes. */
  @Get('entries/:id')
  forEntry(
    @CurrentUser() user: RequestUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.decoder.forEntry(user.id, id);
  }
}
