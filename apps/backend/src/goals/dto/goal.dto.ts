import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  Validate,
  ValidatorConstraint,
  ValidateIf,
  ValidatorConstraintInterface,
} from 'class-validator';
import { isCalendarDate } from '../../common/calendar';
import { MAX_AMOUNT_MINOR } from '../../common/money';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** A blank note is no note. */
const blankToNull = ({ value }: { value: unknown }): unknown => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
};

@ValidatorConstraint({ name: 'goalTargetDate', async: false })
class TargetDateConstraint implements ValidatorConstraintInterface {
  validate(value: unknown) {
    return isCalendarDate(value);
  }

  defaultMessage() {
    return 'targetDate must be a real calendar date written as YYYY-MM-DD';
  }
}

const TARGET_MESSAGE =
  'targetAmountMinor must be a whole number of paise greater than zero';
const SAVED_MESSAGE =
  'savedAmountMinor must be a whole number of paise, zero or more';
const TOO_LARGE = 'amount is larger than this app can record';

export class CreateGoalDto {
  @Transform(trim)
  @IsString({ message: 'name must be text' })
  @MinLength(1, { message: 'name is needed, 1 to 60 characters' })
  @MaxLength(60, { message: 'name must be 60 characters or fewer' })
  name!: string;

  /** Integer paise. */
  @IsInt({ message: TARGET_MESSAGE })
  @Min(1, { message: TARGET_MESSAGE })
  @Max(MAX_AMOUNT_MINOR, { message: TOO_LARGE })
  targetAmountMinor!: number;

  /** The starting point, integer paise; zero when omitted. */
  @IsOptional()
  @IsInt({ message: SAVED_MESSAGE })
  @Min(0, { message: SAVED_MESSAGE })
  @Max(MAX_AMOUNT_MINOR, { message: TOO_LARGE })
  savedAmountMinor?: number;

  /** YYYY-MM-DD, still ahead of today (checked against IST in the service). */
  @IsOptional()
  @Validate(TargetDateConstraint)
  targetDate?: string;

  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @MaxLength(200, { message: 'note must be 200 characters or fewer' })
  note?: string | null;
}

export class UpdateGoalDto {
  @IsOptional()
  @Transform(trim)
  @IsString({ message: 'name must be text' })
  @MinLength(1, { message: 'name is needed, 1 to 60 characters' })
  @MaxLength(60, { message: 'name must be 60 characters or fewer' })
  name?: string;

  @IsOptional()
  @IsInt({ message: TARGET_MESSAGE })
  @Min(1, { message: TARGET_MESSAGE })
  @Max(MAX_AMOUNT_MINOR, { message: TOO_LARGE })
  targetAmountMinor?: number;

  @IsOptional()
  @IsInt({ message: SAVED_MESSAGE })
  @Min(0, { message: SAVED_MESSAGE })
  @Max(MAX_AMOUNT_MINOR, { message: TOO_LARGE })
  savedAmountMinor?: number;

  /** null clears the date. A changed date must still be ahead of today. */
  @IsOptional()
  @Validate(TargetDateConstraint)
  targetDate?: string | null;

  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @MaxLength(200, { message: 'note must be 200 characters or fewer' })
  note?: string | null;

  /** Completing, setting aside and restoring are all just a status change. */
  @IsOptional()
  @IsIn(['ACTIVE', 'COMPLETED', 'ABANDONED'])
  status?: 'ACTIVE' | 'COMPLETED' | 'ABANDONED';
}

export class ExploreGoalQueryDto {
  /**
   * Paise a month more (positive) or less (negative) than the recent typical
   * month. The person chooses the number; nothing suggests one.
   */
  @Type(() => Number)
  @IsInt({ message: 'changeMinor must be a whole number of paise' })
  @Min(-MAX_AMOUNT_MINOR)
  @Max(MAX_AMOUNT_MINOR)
  changeMinor!: number;
}

/** Story 12.5: one change the person chooses. Nothing suggests one. */
export class WhatIfQueryDto {
  @IsIn(['category', 'income', 'oneOff'])
  change!: 'category' | 'income' | 'oneOff';

  /** For a category change: one of the person's own spending categories. */
  @ValidateIf((o: WhatIfQueryDto) => o.change === 'category')
  @IsString()
  categoryId?: string;

  /**
   * Paise. For category and income: the change per month, more (positive) or
   * less (negative). For a one-off: positive is money going out, negative is
   * money coming in.
   */
  @Type(() => Number)
  @IsInt({ message: 'amountMinor must be a whole number of paise' })
  @Min(-MAX_AMOUNT_MINOR)
  @Max(MAX_AMOUNT_MINOR)
  amountMinor!: number;
}
