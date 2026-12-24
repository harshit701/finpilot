import {
  BadRequestException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma, User } from '../generated/prisma/client';
import { RegisterUserDto } from './dto/register-user.dto';
import * as bcrypt from 'bcrypt';
import { LoginUserDto } from './dto/login-user.dto';
import { JwtService } from '@nestjs/jwt';
import {
  JwtPayload,
  RefreshTokenPayload,
} from './interfaces/jwt-payload.interface';
import type { StringValue } from 'ms';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import {
  RefreshTokenAlreadyUsedError,
  SessionsService,
} from '../sessions/sessions.service';
import type { AuthenticatedUser } from './types/authenticated-user.type';
import { MailService } from '../mail/mail.service';
import { AuthTokensService } from '../tokens/auth-tokens.service';
import { ConfirmResetDto } from './dto/confirm-reset.dto';
import { defaultCategoryRows } from '../categories/default-categories';

/**
 * Response message returned by /auth/register.
 *
 * Intentionally identical for success, duplicate-email, and any other
 * non-error outcome. The endpoint must not leak whether an email is
 * already registered (defense against user-enumeration attacks).
 */
const REGISTER_GENERIC_RESPONSE = {
  message:
    'If the email is not already registered, a confirmation has been sent.',
};

const RESET_REQUEST_RESPONSE = {
  message: 'If an account exists for that address, a reset link is on its way.',
};

const VERIFY_RESEND_RESPONSE = {
  message: 'If your address still needs confirming, a new link is on its way.',
};

const LINK_PROBLEM_MESSAGE =
  'This link has expired or has already been used. Request a new one to continue.';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly sessionsService: SessionsService,
    private readonly mailService: MailService,
    private readonly authTokens: AuthTokensService,
  ) {}
  async register(registerUserDto: RegisterUserDto) {
    const { email, password, firstName, lastName } = registerUserDto;

    const passwordHash = await this.hashPassword(password);

    // Equalize timing on the response so an attacker cannot distinguish
    // "email not registered" from "email already registered" by measuring
    // the duration of /auth/register. The dummy compare is a real bcrypt
    // comparison whose result we discard; it adds the same amount of work
    // to the success path as the failure path.
    const dummyHash = await this.getDummyPasswordHash();
    const equalize = bcrypt.compare(password, dummyHash);

    let created: AuthenticatedUser;
    try {
      created = await this.prisma.user.create({
        data: {
          email,
          passwordHash,
          firstName,
          lastName,
          // Provisioned in the same statement as the account, so a user
          // can never exist without categories (Story 2.1).
          categories: { create: defaultCategoryRows() },
        },
        omit: {
          passwordHash: true,
        },
      });
    } catch (err) {
      const isUniqueViolation =
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002';

      // Wait for the dummy compare regardless of branch so the two paths
      // take the same wall-clock time before responding.
      await equalize;

      if (isUniqueViolation) {
        return REGISTER_GENERIC_RESPONSE;
      }

      throw err;
    }

    await equalize;

    this.runInBackground(() => this.sendVerification(created));

    return REGISTER_GENERIC_RESPONSE;
  }

  async login(loginUserDto: LoginUserDto) {
    const { email, password } = loginUserDto;

    const user = await this.findUserByEmail(email);

    // Equalize timing on the user-missing branch. The dummy compare is
    // a real bcrypt comparison whose result we discard.
    const dummyHash = await this.getDummyPasswordHash();
    const equalize = bcrypt.compare(password, dummyHash);

    if (!user || user.isDeleted) {
      await equalize;
      throw new UnauthorizedException('Invalid email or password');
    }

    const isPasswordMatch = await this.comparePasswords(
      password,
      user.passwordHash,
    );

    if (!isPasswordMatch) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const familyId = randomUUID();
    const refreshToken = await this.generateRefreshToken(user, familyId);
    const session = await this.sessionsService.createSession(
      user.id,
      refreshToken,
      familyId,
    );
    const accessToken = await this.generateAccessToken(user, session.id);

    await this.recordLogin(user.id);

    return { accessToken, refreshToken };
  }

  /** Story 9.7: last-login time for later re-engagement. Never blocks a login. */
  private async recordLogin(userId: string) {
    try {
      await this.prisma.user.update({
        where: { id: userId },
        data: { lastLoginAt: new Date() },
        select: { id: true },
      });
    } catch {
      // Best effort: failing to note the time must not fail a sign-in.
    }
  }

  me(user: AuthenticatedUser) {
    return {
      user,
    };
  }

  async logout(sessionId: string) {
    // The whole login goes, not only its newest row: an access token issued
    // before the last refresh carries an older row's id and must stop too.
    await this.sessionsService.revokeFamilyOf(sessionId);

    return {
      message: 'Logged out successfully',
    };
  }

  async refresh(refreshTokenDto: RefreshTokenDto) {
    const { refresh_token } = refreshTokenDto;

    const payload = await this.verifyRefreshToken(refresh_token);

    const session = await this.sessionsService.findByRawToken(refresh_token);

    if (
      !session ||
      session.revokedAt ||
      session.expiresAt < new Date() ||
      session.familyId !== payload.family_id
    ) {
      throw new UnauthorizedException('Invalid Refresh Token');
    }

    if (session.replacedById) {
      // The token being presented was already rotated away once. The only
      // explanation for it resurfacing is that two parties now hold a copy
      // of it, so the whole rotation family is killed rather than guessing
      // which party is legitimate.
      await this.sessionsService.revokeFamily(session.familyId);
      throw new UnauthorizedException('Invalid Refresh Token');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      omit: { passwordHash: true },
    });

    if (!user || user.isDeleted) {
      throw new UnauthorizedException('Invalid Refresh Token');
    }

    const newRefreshToken = await this.generateRefreshToken(
      user,
      session.familyId,
    );
    let newSession: Awaited<ReturnType<SessionsService['rotate']>>;
    try {
      newSession = await this.sessionsService.rotate(
        session,
        user.id,
        newRefreshToken,
      );
    } catch (err) {
      if (!(err instanceof RefreshTokenAlreadyUsedError)) throw err;
      // Lost the race to another refresh with the same token: reuse.
      await this.sessionsService.revokeFamily(session.familyId);
      throw new UnauthorizedException('Invalid Refresh Token');
    }
    const accessToken = await this.generateAccessToken(user, newSession.id);

    return { accessToken, refreshToken: newRefreshToken };
  }

  requestPasswordReset(email: string) {
    // Everything that differs between a known and unknown address happens
    // after the response is returned, so neither the body nor the timing
    // reveals whether the account exists.
    this.runInBackground(async () => {
      const user = await this.findUserByEmail(email);
      if (!user || user.isDeleted) return;

      const token = await this.authTokens.issue(user.id, 'PASSWORD_RESET');
      await this.mailService.sendPasswordResetEmail(user.email, token);
    });

    return RESET_REQUEST_RESPONSE;
  }

  async confirmPasswordReset(dto: ConfirmResetDto) {
    const lookup = await this.authTokens.lookup(dto.token, 'PASSWORD_RESET');

    if (lookup.status !== 'valid') {
      throw new BadRequestException(LINK_PROBLEM_MESSAGE);
    }

    const user = await this.prisma.user.findUnique({
      where: { id: lookup.token.userId },
    });

    if (!user || user.isDeleted) {
      throw new BadRequestException(LINK_PROBLEM_MESSAGE);
    }

    if (await this.comparePasswords(dto.password, user.passwordHash)) {
      throw new BadRequestException(
        'Choose a password different from your current one.',
      );
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: await this.hashPassword(dto.password) },
    });
    await this.authTokens.consume(lookup.token.id);
    // Every session goes, including any held by an intruder.
    await this.sessionsService.revokeAllForUser(user.id);

    this.runInBackground(() =>
      this.mailService.sendPasswordChangedEmail(user.email),
    );

    return { message: 'Your password has been changed. Log in to continue.' };
  }

  resendVerification(user: AuthenticatedUser) {
    if (!user.isEmailVerified) {
      this.runInBackground(() => this.sendVerification(user));
    }

    return VERIFY_RESEND_RESPONSE;
  }

  async verifyEmail(rawToken: string) {
    const lookup = await this.authTokens.lookup(rawToken, 'EMAIL_VERIFICATION');

    if (lookup.status === 'unknown' || lookup.status === 'expired') {
      throw new BadRequestException(LINK_PROBLEM_MESSAGE);
    }

    const user = await this.prisma.user.findUnique({
      where: { id: lookup.token.userId },
      omit: { passwordHash: true },
    });

    if (!user || user.isDeleted) {
      throw new BadRequestException(LINK_PROBLEM_MESSAGE);
    }

    if (lookup.status === 'used') {
      // Following the link twice is not an error, but a spent link for an
      // address that is not verified (e.g. replaced by a newer one) is.
      if (user.isEmailVerified) return { message: 'Your email is confirmed.' };
      throw new BadRequestException(LINK_PROBLEM_MESSAGE);
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { isEmailVerified: true, emailVerifiedAt: new Date() },
    });
    await this.authTokens.consume(lookup.token.id);

    return { message: 'Your email is confirmed.' };
  }

  /** Issues a fresh verification token and emails it. */
  async sendVerification(user: Pick<AuthenticatedUser, 'id' | 'email'>) {
    const token = await this.authTokens.issue(user.id, 'EMAIL_VERIFICATION');
    await this.mailService.sendVerificationEmail(user.email, token);
  }

  /**
   * Runs side effects (token writes, email delivery) without making the
   * response wait on them; failures are logged, never surfaced.
   */
  private runInBackground(work: () => Promise<unknown>) {
    work().catch((err: unknown) => {
      this.logger.error(
        'Background auth task failed',
        err instanceof Error ? err.stack : undefined,
      );
    });
  }

  private async findUserByEmail(email: string) {
    const user = await this.prisma.user.findUnique({
      where: { email },
    });

    return user;
  }

  private async hashPassword(password: string) {
    const saltRounds = Number(
      this.configService.get<string>('BCRYPT_SALT_ROUNDS'),
    );
    return bcrypt.hash(password, saltRounds);
  }

  private async comparePasswords(password: string, hashedPassword: string) {
    return bcrypt.compare(password, hashedPassword);
  }

  /**
   * Lazily-computed bcrypt hash used to equalize timing on /auth/register.
   * The plaintext is deliberately not a real password. The hash is never
   * persisted and is only used for a one-shot bcrypt.compare that we await
   * to consume CPU cycles.
   */
  private dummyPasswordHashPromise?: Promise<string>;

  private async getDummyPasswordHash(): Promise<string> {
    if (!this.dummyPasswordHashPromise) {
      const saltRounds = Number(
        this.configService.get<string>('BCRYPT_SALT_ROUNDS'),
      );
      this.dummyPasswordHashPromise = bcrypt.hash(
        'timing-equalization-only-not-a-real-password',
        saltRounds,
      );
    }
    return this.dummyPasswordHashPromise;
  }

  private async generateAccessToken(
    user: Pick<User, 'id' | 'isEmailVerified'>,
    sessionId: string,
  ) {
    const payload: Omit<JwtPayload, 'iat' | 'exp'> = {
      sub: user.id,
      sid: sessionId,
      emailVerified: user.isEmailVerified,
    };

    return this.jwtService.signAsync(payload);
  }

  private async generateRefreshToken(user: Pick<User, 'id'>, familyId: string) {
    const payload: Omit<RefreshTokenPayload, 'iat' | 'exp'> = {
      sub: user.id,
      family_id: familyId,
      jti: randomUUID(),
    };

    return this.jwtService.signAsync(payload, {
      secret: this.configService.getOrThrow<string>('JWT_REFRESH_SECRET'),
      expiresIn: this.configService.getOrThrow<StringValue>(
        'JWT_REFRESH_EXPIRES_IN',
      ),
    });
  }

  private async verifyRefreshToken(
    refreshToken: string,
  ): Promise<RefreshTokenPayload> {
    try {
      return await this.jwtService.verifyAsync<RefreshTokenPayload>(
        refreshToken,
        {
          secret: this.configService.getOrThrow<string>('JWT_REFRESH_SECRET'),
        },
      );
    } catch {
      throw new UnauthorizedException('Invalid refresh token');
    }
  }
}
