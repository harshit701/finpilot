import {
  ArgumentsHost,
  Patch,
  Query,
  Body,
  Catch,
  Controller,
  Delete,
  ExceptionFilter,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  PayloadTooLargeException,
  Post,
  Put,
  UploadedFile,
  UseFilters,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes } from '@nestjs/swagger';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { EmailVerifiedGuard } from '../auth/guards/email-verified.guard';
import { ConsentGuard } from '../privacy/consent.guard';
import { RequireVerifiedEmail } from '../auth/decorators/require-verified-email.decorator';
import { CurrentUser } from '../auth/decorators/get-user.decorator';
import type { RequestUser } from '../auth/types/authenticated-user.type';
import { ImportsService } from './imports.service';
import { ImportRowsService } from './imports-rows.service';
import { ImportsCommitService } from './imports-commit.service';
import {
  AssignGroupDto,
  BulkDuplicatesDto,
  GroupsQueryDto,
  PatchRowDto,
  ReverseDto,
  RowsQueryDto,
} from './dto/rows.dto';
import { MappingBodyDto } from './dto/mapping.dto';
import { IMPORT_LIMITS, PROBLEM_COPY } from './parsing/grid';

/**
 * Multer stops reading at the size limit and raises a generic "File too
 * large". Say the limit instead, in the same words as the upload screen.
 */
@Catch(PayloadTooLargeException)
export class UploadTooLargeFilter implements ExceptionFilter {
  catch(_exception: PayloadTooLargeException, host: ArgumentsHost) {
    host
      .switchToHttp()
      .getResponse<Response>()
      .status(HttpStatus.PAYLOAD_TOO_LARGE)
      // The one error shape (Story 9.2).
      .json({
        error: {
          code: 'PAYLOAD_TOO_LARGE',
          message: PROBLEM_COPY.too_large,
        },
      });
  }
}

// Identity comes from the verified session only; no route accepts a user id.
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, EmailVerifiedGuard, ConsentGuard)
@RequireVerifiedEmail()
@Controller('imports')
export class ImportsController {
  constructor(
    private readonly imports: ImportsService,
    private readonly rows: ImportRowsService,
    private readonly commits: ImportsCommitService,
  ) {}

  /** The limits, so the screen can state them before anyone uploads. */
  @Get('limits')
  limits() {
    return this.imports.limits();
  }

  @Post()
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  @UseFilters(UploadTooLargeFilter)
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      // One byte over the limit, so a file at exactly the limit is accepted
      // and anything larger is stopped without being buffered in full.
      limits: {
        fileSize: IMPORT_LIMITS.maxFileBytes + 1,
        files: 1,
        fields: 2,
        parts: 4,
      },
    }),
  )
  upload(
    @CurrentUser() user: RequestUser,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    return this.imports.upload(user.id, file);
  }

  @Get()
  list(@CurrentUser() user: RequestUser) {
    return this.imports.list(user.id);
  }

  @Get(':id')
  get(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.imports.get(user.id, id);
  }

  @Delete(':id')
  discard(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.imports.discard(user.id, id);
  }

  @Post(':id/mapping/preview')
  previewMapping(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body() body: MappingBodyDto,
  ) {
    return this.imports.previewMapping(user.id, id, body.mapping);
  }

  @Put(':id/mapping')
  confirmMapping(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body() body: MappingBodyDto,
  ) {
    return this.imports.confirmMapping(user.id, id, body.mapping);
  }

  @Get(':id/rows')
  listRows(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Query() query: RowsQueryDto,
  ) {
    return this.rows.list(user.id, id, query);
  }

  @Patch(':id/rows/:rowId')
  patchRow(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Param('rowId') rowId: string,
    @Body() dto: PatchRowDto,
  ) {
    return this.rows.patchRow(user.id, id, rowId, dto);
  }

  @Post(':id/duplicates/bulk')
  bulkDuplicates(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body() dto: BulkDuplicatesDto,
  ) {
    return this.rows.bulkDuplicates(user.id, id, dto);
  }

  @Get(':id/groups')
  groups(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Query() query: GroupsQueryDto,
  ) {
    return this.rows.groups(user.id, id, query);
  }

  @Post(':id/groups/assign')
  assignGroup(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body() dto: AssignGroupDto,
  ) {
    return this.rows.assignGroup(user.id, id, {
      ...dto,
      categoryId: dto.categoryId ?? null,
    });
  }

  @Post(':id/groups/accept-suggestions')
  acceptSuggestions(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.rows.acceptSuggestions(user.id, id);
  }

  @Get(':id/preview')
  preview(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Query() query: RowsQueryDto,
  ) {
    return this.commits.preview(user.id, id, query);
  }

  // Adding is its own explicit action, never a side effect of looking.
  @Post(':id/commit')
  @HttpCode(200)
  commit(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.commits.commit(user.id, id);
  }

  @Get(':id/reversal')
  reversal(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.commits.reversalPreview(user.id, id);
  }

  @Post(':id/reverse')
  @HttpCode(200)
  reverse(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body() dto: ReverseDto,
  ) {
    return this.commits.reverse(user.id, id, dto.acknowledgeEdited === true);
  }
}
