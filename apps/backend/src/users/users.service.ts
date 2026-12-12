import {
  ConflictException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { MailService } from '../mail/mail.service';
import { AuthTokensService } from '../tokens/auth-tokens.service';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { UpdateProfileDto } from './dto/update-profile.dto';

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailService: MailService,
    private readonly authTokens: AuthTokensService,
  ) {}

  async getProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      omit: { passwordHash: true },
    });

    if (!user || user.isDeleted) throw new UnauthorizedException();

    return { user };
  }

  async updateProfile(userId: string, dto: UpdateProfileDto) {
    const current = await this.prisma.user.findUnique({
      where: { id: userId },
    });

    if (!current || current.isDeleted) throw new UnauthorizedException();

    const data: Prisma.UserUpdateInput = {};

    if (dto.firstName !== undefined) data.firstName = dto.firstName;
    if (dto.lastName !== undefined) data.lastName = dto.lastName;
    if (dto.monthlyIncomeMinor !== undefined) {
      data.monthlyIncomeMinor = dto.monthlyIncomeMinor;
    }
    if (dto.incomeRegularity !== undefined) {
      data.incomeRegularity = dto.incomeRegularity;
    }
    if (dto.dependants !== undefined) data.dependants = dto.dependants;

    const emailChanged = dto.email !== undefined && dto.email !== current.email;

    if (emailChanged) {
      const passwordOk = await bcrypt.compare(
        dto.currentPassword ?? '',
        current.passwordHash,
      );
      if (!passwordOk) {
        throw new UnauthorizedException('Current password is incorrect.');
      }

      data.email = dto.email;
      // A changed address is unverified until its owner confirms it.
      data.isEmailVerified = false;
      data.emailVerifiedAt = null;
    }

    let user: AuthenticatedUser;
    try {
      user = await this.prisma.user.update({
        where: { id: userId },
        data,
        omit: { passwordHash: true },
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        throw new ConflictException('That email address is already in use.');
      }
      throw err;
    }

    if (emailChanged) {
      this.authTokens
        .issue(user.id, 'EMAIL_VERIFICATION')
        .then((token) =>
          this.mailService.sendVerificationEmail(user.email, token),
        )
        .catch((err: unknown) =>
          this.logger.error(
            'Failed to send verification after email change',
            err instanceof Error ? err.stack : undefined,
          ),
        );
    }

    return { user };
  }
}
