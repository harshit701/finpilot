import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { EmailVerifiedGuard } from '../auth/guards/email-verified.guard';
import { ConsentGuard } from '../privacy/consent.guard';
import { RequireVerifiedEmail } from '../auth/decorators/require-verified-email.decorator';
import { CurrentUser } from '../auth/decorators/get-user.decorator';
import type { RequestUser } from '../auth/types/authenticated-user.type';
import { TransactionsService } from './transactions.service';
import {
  CreateTransactionDto,
  ListTransactionsQueryDto,
  SuggestionsQueryDto,
  UpdateTransactionDto,
} from './dto/transaction.dto';

// Identity comes from the verified session only; no route accepts a user id.
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, EmailVerifiedGuard, ConsentGuard)
@RequireVerifiedEmail()
@Controller('transactions')
export class TransactionsController {
  constructor(private readonly transactions: TransactionsService) {}

  @Post()
  create(@CurrentUser() user: RequestUser, @Body() dto: CreateTransactionDto) {
    return this.transactions.create(user.id, dto);
  }

  @Get()
  list(
    @CurrentUser() user: RequestUser,
    @Query() query: ListTransactionsQueryDto,
  ) {
    return this.transactions.list(user.id, query);
  }

  // Declared before the ':id' routes so "suggestions" is never read as an id.
  @Get('suggestions')
  suggestions(
    @CurrentUser() user: RequestUser,
    @Query() query: SuggestionsQueryDto,
  ) {
    return this.transactions.suggestions(user.id, query.direction ?? 'EXPENSE');
  }

  @Patch(':id')
  update(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body() dto: UpdateTransactionDto,
  ) {
    return this.transactions.update(user.id, id, dto);
  }

  @Delete(':id')
  remove(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.transactions.remove(user.id, id);
  }

  @Post(':id/restore')
  restore(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.transactions.restore(user.id, id);
  }
}
