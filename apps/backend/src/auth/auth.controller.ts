import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard, seconds } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import { RegisterUserDto } from './dto/register-user.dto';
import { LoginUserDto } from './dto/login-user.dto';

import {
  ApiBearerAuth,
  ApiBody,
  ApiOkResponse,
  ApiOperation,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { LoginThrottlerGuard } from './guards/login-throttler.guard';
import { IpRateLimitGuard, IpRateLimited } from './guards/ip-rate-limit.guard';
import { CurrentUser } from './decorators/get-user.decorator';
import type {
  AuthenticatedUser,
  RequestUser,
} from './types/authenticated-user.type';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { RequestResetDto } from './dto/request-reset.dto';
import { ConfirmResetDto } from './dto/confirm-reset.dto';
import { TokenDto } from './dto/token.dto';
import { EmailThrottlerGuard } from './guards/email-throttler.guard';
import { TokenPairDto } from './dto/token-pair.dto';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Get('health')
  health() {
    return this.authService.healthCheck();
  }

  @UseGuards(IpRateLimitGuard)
  @IpRateLimited({
    name: 'register',
    limitKey: 'REGISTER_IP_LIMIT',
    defaultLimit: 10,
    ttlMs: 60 * 60_000,
  })
  @Post('register')
  register(@Body() registerUserDto: RegisterUserDto) {
    return this.authService.register(registerUserDto);
  }

  // Per address across all emails, then per email across all addresses.
  @UseGuards(IpRateLimitGuard, LoginThrottlerGuard)
  @IpRateLimited({
    name: 'login',
    limitKey: 'LOGIN_IP_LIMIT',
    defaultLimit: 20,
    ttlMs: 15 * 60_000,
  })
  @Throttle({ default: { limit: 4, ttl: seconds(60) } })
  @HttpCode(200)
  @Post('login')
  login(@Body() loginUserDto: LoginUserDto) {
    return this.authService.login(loginUserDto);
  }

  @ApiBearerAuth('JWT-auth')
  @UseGuards(JwtAuthGuard)
  @HttpCode(200)
  @Post('logout')
  logout(@CurrentUser() user: RequestUser) {
    return this.authService.logout(user.sid);
  }

  @ApiBearerAuth('JWT-auth')
  @UseGuards(JwtAuthGuard)
  @Get('me')
  me(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.me(user);
  }

  @ApiOperation({
    summary: 'Rotate refresh token',
    description:
      'Exchanges a valid refresh token for a new access + refresh token pair. ' +
      'The presented refresh token is invalidated; the new refresh token must be used subsequently.',
  })
  @ApiBody({ type: RefreshTokenDto })
  @ApiOkResponse({ description: 'New token pair.', type: TokenPairDto })
  @ApiUnauthorizedResponse({
    description: 'Refresh token is invalid, expired, or rotated out.',
  })
  @HttpCode(200)
  @Post('refresh')
  refresh(@Body() refreshTokenDto: RefreshTokenDto) {
    return this.authService.refresh(refreshTokenDto);
  }

  @UseGuards(EmailThrottlerGuard)
  @Throttle({ default: { limit: 3, ttl: seconds(60 * 15) } })
  @Post('reset/request')
  requestReset(@Body() dto: RequestResetDto) {
    return this.authService.requestPasswordReset(dto.email);
  }

  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: seconds(60 * 15) } })
  @Post('reset/confirm')
  confirmReset(@Body() dto: ConfirmResetDto) {
    return this.authService.confirmPasswordReset(dto);
  }

  @ApiBearerAuth('JWT-auth')
  @UseGuards(JwtAuthGuard, EmailThrottlerGuard)
  @Throttle({ default: { limit: 3, ttl: seconds(60 * 15) } })
  @Post('verify/resend')
  resendVerification(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.resendVerification(user);
  }

  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: seconds(60 * 15) } })
  @Post('verify')
  verify(@Body() dto: TokenDto) {
    return this.authService.verifyEmail(dto.token);
  }
}
