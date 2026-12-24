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
import { GoalsService } from './goals.service';
import {
  CreateGoalDto,
  ExploreGoalQueryDto,
  UpdateGoalDto,
} from './dto/goal.dto';

// Identity comes from the verified session only; no route accepts a user id,
// and every lookup is scoped to it, so another person's goal is "not found".
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, EmailVerifiedGuard, ConsentGuard)
@RequireVerifiedEmail()
@Controller('goals')
export class GoalsController {
  constructor(private readonly goals: GoalsService) {}

  @Get()
  list(@CurrentUser() user: RequestUser) {
    return this.goals.list(user.id);
  }

  @Post()
  create(@CurrentUser() user: RequestUser, @Body() dto: CreateGoalDto) {
    return this.goals.create(user.id, dto);
  }

  @Get(':id')
  get(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.goals.get(user.id, id);
  }

  /** The same arithmetic with the monthly amount moved by a stated figure. */
  @Get(':id/explore')
  explore(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Query() query: ExploreGoalQueryDto,
  ) {
    return this.goals.explore(user.id, id, query.changeMinor);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body() dto: UpdateGoalDto,
  ) {
    return this.goals.update(user.id, id, dto);
  }

  @Delete(':id')
  remove(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.goals.remove(user.id, id);
  }
}
