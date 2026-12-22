import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { CompletenessModule } from '../completeness/completeness.module';
import { DeclarationModule } from '../declaration/declaration.module';
import { ContentService } from './content/content.service';
import { FiguresService } from './figures.service';
import { EducationController } from './education/education.controller';
import { EducationService } from './education/education.service';
import { ObservationsController } from './observations/observations.controller';
import { ObservationsService } from './observations/observations.service';
import { LessonsController } from './lessons/lessons.controller';
import { LessonsService } from './lessons/lessons.service';
import { DecoderController } from './decoder/decoder.controller';
import { DecoderService } from './decoder/decoder.service';
import { ChecksController } from './checks/checks.controller';
import { ChecksService } from './checks/checks.service';

/** Epic 7: the content store, concept education and situational observations. */
@Module({
  imports: [PrismaModule, CompletenessModule, DeclarationModule],
  controllers: [
    EducationController,
    ObservationsController,
    LessonsController,
    DecoderController,
    ChecksController,
  ],
  providers: [
    ContentService,
    FiguresService,
    EducationService,
    ObservationsService,
    LessonsService,
    DecoderService,
    ChecksService,
  ],
  exports: [ContentService],
})
export class UnderstandingModule {}
