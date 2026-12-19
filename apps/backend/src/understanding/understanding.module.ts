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

/** Epic 7: the content store, concept education and situational observations. */
@Module({
  imports: [PrismaModule, CompletenessModule, DeclarationModule],
  controllers: [EducationController, ObservationsController],
  providers: [
    ContentService,
    FiguresService,
    EducationService,
    ObservationsService,
  ],
  exports: [ContentService],
})
export class UnderstandingModule {}
