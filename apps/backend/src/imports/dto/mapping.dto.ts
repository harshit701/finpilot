import { Type } from 'class-transformer';
import {
  IsDefined,
  IsIn,
  IsInt,
  IsOptional,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { DATE_FORMATS, type DateFormat } from '../parsing/dates';
import type { AmountMode } from '../parsing/structure';

const COLUMN = {
  message:
    'The column chosen for $property is not a column number from this file.',
};

/**
 * The roles a person assigns to the file's columns. A role that is not used is
 * null. IsOptional skips the checks for null, so null means "not assigned".
 */
export class MappingDto {
  @IsOptional()
  @IsInt(COLUMN)
  @Min(0)
  @Max(99)
  date: number | null = null;

  @IsOptional()
  @IsInt(COLUMN)
  @Min(0)
  @Max(99)
  description: number | null = null;

  @IsIn(['signed', 'split', 'indicator'])
  amountMode!: AmountMode;

  @IsOptional()
  @IsInt(COLUMN)
  @Min(0)
  @Max(99)
  amount: number | null = null;

  @IsOptional()
  @IsInt(COLUMN)
  @Min(0)
  @Max(99)
  debit: number | null = null;

  @IsOptional()
  @IsInt(COLUMN)
  @Min(0)
  @Max(99)
  credit: number | null = null;

  @IsOptional()
  @IsInt(COLUMN)
  @Min(0)
  @Max(99)
  indicator: number | null = null;

  @IsIn(['out', 'in'])
  negativeMeans!: 'out' | 'in';

  @IsOptional()
  @IsIn([...DATE_FORMATS])
  dateFormat: DateFormat | null = null;

  @IsOptional()
  @IsInt(COLUMN)
  @Min(0)
  @Max(99)
  reference: number | null = null;
}

/** Body of PUT /imports/:id/mapping and POST /imports/:id/mapping/preview. */
export class MappingBodyDto {
  @IsDefined()
  @ValidateNested()
  @Type(() => MappingDto)
  mapping!: MappingDto;
}
