import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import type { Response } from 'express';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { PrismaService } from '../prisma/prisma.service';

const DB_TIMEOUT_MS = 2_000;

/**
 * Reports whether the application can actually reach its database, not just
 * that the process is up. Public by design (an orchestrator calls it without
 * a session) and reveals nothing beyond up or down.
 */
@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @ApiOperation({ summary: 'Application and database reachability' })
  @ApiResponse({
    status: 200,
    description: 'The application and database are reachable.',
  })
  @ApiResponse({ status: 503, description: 'The database cannot be reached.' })
  async check(@Res({ passthrough: true }) res: Response) {
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        this.prisma.$queryRaw`SELECT 1`,
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('timeout')), DB_TIMEOUT_MS);
        }),
      ]);
      return { status: 'ok', database: 'up' };
    } catch {
      // A probe reads this body, so it is not run through the error envelope.
      res.status(HttpStatus.SERVICE_UNAVAILABLE);
      return { status: 'unavailable', database: 'down' };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
