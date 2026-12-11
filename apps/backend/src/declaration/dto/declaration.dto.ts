import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  Equals,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { MAX_AMOUNT_MINOR } from '../../common/money';

export const COVER_ANSWERS = ['YES', 'NO', 'UNSURE'] as const;
export type CoverValue = (typeof COVER_ANSWERS)[number];

export const CONFIRMABLE_FACTS = [
  'healthCover',
  'termCover',
  'savedMinor',
  'obligations',
] as const;
export type ConfirmableFact = (typeof CONFIRMABLE_FACTS)[number];

/** Most itemised obligations a person can list. */
export const MAX_OBLIGATIONS = 50;

/**
 * Any subset of declared facts. An absent key leaves a fact untouched and
 * `null` clears it back to unanswered, which is a different state from any
 * answer (including UNSURE and a saved amount of 0).
 */
export class UpdateDeclarationDto {
  @IsOptional()
  @IsIn(COVER_ANSWERS)
  healthCover?: CoverValue | null;

  @IsOptional()
  @IsIn(COVER_ANSWERS)
  termCover?: CoverValue | null;

  /** Integer paise. 0 means "none set aside", not "unanswered". */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_AMOUNT_MINOR)
  savedMinor?: number | null;

  /**
   * `true` records "no regular obligations" as an answer; `null` clears the
   * whole obligations answer, including any listed items.
   */
  @IsOptional()
  @Equals(true)
  obligationsNone?: true | null;
}

export class ConfirmFactsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(CONFIRMABLE_FACTS.length)
  @ArrayUnique()
  @IsIn(CONFIRMABLE_FACTS, { each: true })
  facts!: ConfirmableFact[];
}

export class CreateObligationDto {
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : (value as unknown),
  )
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  name!: string;

  /** Integer paise per month. */
  @IsInt()
  @Min(1)
  @Max(MAX_AMOUNT_MINOR)
  amountMinor!: number;
}

export class UpdateObligationDto {
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : (value as unknown),
  )
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  name?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_AMOUNT_MINOR)
  amountMinor?: number;
}
