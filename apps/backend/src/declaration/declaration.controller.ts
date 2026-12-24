import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { EmailVerifiedGuard } from '../auth/guards/email-verified.guard';
import { ConsentGuard } from '../privacy/consent.guard';
import { RequireVerifiedEmail } from '../auth/decorators/require-verified-email.decorator';
import { CurrentUser } from '../auth/decorators/get-user.decorator';
import type { RequestUser } from '../auth/types/authenticated-user.type';
import { DeclarationService } from './declaration.service';
import {
  ConfirmFactsDto,
  CreateObligationDto,
  UpdateDeclarationDto,
  UpdateObligationDto,
} from './dto/declaration.dto';

// Identity comes from the verified session only; no route accepts a user id.
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, EmailVerifiedGuard, ConsentGuard)
@RequireVerifiedEmail()
@Controller('declaration')
export class DeclarationController {
  constructor(private readonly declaration: DeclarationService) {}

  @Get()
  get(@CurrentUser() user: RequestUser) {
    return this.declaration.get(user.id);
  }

  @Patch()
  update(@CurrentUser() user: RequestUser, @Body() dto: UpdateDeclarationDto) {
    return this.declaration.update(user.id, dto);
  }

  @Post('confirm')
  @HttpCode(200)
  confirm(@CurrentUser() user: RequestUser, @Body() dto: ConfirmFactsDto) {
    return this.declaration.confirm(user.id, dto);
  }

  @Post('staleness/dismiss')
  @HttpCode(200)
  dismissStaleness(@CurrentUser() user: RequestUser) {
    return this.declaration.dismissStaleness(user.id);
  }

  @Post('offer/dismiss')
  @HttpCode(200)
  dismissOffer(@CurrentUser() user: RequestUser) {
    return this.declaration.dismissOffer(user.id);
  }

  @Post('obligations')
  addObligation(
    @CurrentUser() user: RequestUser,
    @Body() dto: CreateObligationDto,
  ) {
    return this.declaration.addObligation(user.id, dto);
  }

  @Patch('obligations/:id')
  updateObligation(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body() dto: UpdateObligationDto,
  ) {
    return this.declaration.updateObligation(user.id, id, dto);
  }

  @Delete('obligations/:id')
  removeObligation(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.declaration.removeObligation(user.id, id);
  }
}
