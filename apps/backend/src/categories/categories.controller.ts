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
import { CategoriesService } from './categories.service';
import {
  CreateCategoryDto,
  DeleteCategoryQueryDto,
  UpdateCategoryDto,
} from './dto/category.dto';

// Identity comes from the verified session only; no route accepts a user id.
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, EmailVerifiedGuard, ConsentGuard)
@RequireVerifiedEmail()
@Controller('categories')
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Get()
  list(@CurrentUser() user: RequestUser) {
    return this.categories.list(user.id);
  }

  @Post()
  create(@CurrentUser() user: RequestUser, @Body() dto: CreateCategoryDto) {
    return this.categories.create(user.id, dto);
  }

  // Declared before ':id' routes so "restore-defaults" is never read as an id.
  @Post('restore-defaults')
  restoreDefaults(@CurrentUser() user: RequestUser) {
    return this.categories.restoreDefaults(user.id);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body() dto: UpdateCategoryDto,
  ) {
    return this.categories.update(user.id, id, dto);
  }

  @Delete(':id')
  remove(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Query() query: DeleteCategoryQueryDto,
  ) {
    return this.categories.remove(user.id, id, query);
  }
}
