import {
  ArgumentsHost,
  Body,
  Catch,
  Controller,
  Delete,
  ExceptionFilter,
  Get,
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
import { RequireVerifiedEmail } from '../auth/decorators/require-verified-email.decorator';
import { CurrentUser } from '../auth/decorators/get-user.decorator';
import type { RequestUser } from '../auth/types/authenticated-user.type';
import { ImportsService } from './imports.service';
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
      .json({
        statusCode: HttpStatus.PAYLOAD_TOO_LARGE,
        message: PROBLEM_COPY.too_large,
        error: 'Payload Too Large',
      });
  }
}

// Identity comes from the verified session only; no route accepts a user id.
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, EmailVerifiedGuard)
@RequireVerifiedEmail()
@Controller('imports')
export class ImportsController {
  constructor(private readonly imports: ImportsService) {}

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
}
