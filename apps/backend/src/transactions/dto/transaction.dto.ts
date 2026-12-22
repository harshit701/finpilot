import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  Validate,
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import {
  MIN_TXN_DATE,
  isCalendarDate,
  todayInIST,
} from '../../common/calendar';
import { MAX_AMOUNT_MINOR } from '../../common/money';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** A blank note is no note. */
const blankToNull = ({ value }: { value: unknown }): unknown => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
};

@ValidatorConstraint({ name: 'transactionDate', async: false })
class TransactionDateConstraint implements ValidatorConstraintInterface {
  validate(value: unknown) {
    return (
      isCalendarDate(value) && value >= MIN_TXN_DATE && value <= todayInIST()
    );
  }

  defaultMessage(args: ValidationArguments) {
    const value = args.value as unknown;
    if (!isCalendarDate(value)) {
      return 'date must be a real calendar date written as YYYY-MM-DD';
    }
    if (value > todayInIST()) {
      return 'date cannot be in the future; record it once it has happened';
    }
    return `date cannot be earlier than ${MIN_TXN_DATE}`;
  }
}

const AMOUNT_MESSAGE =
  'amountMinor must be a whole number of paise greater than zero';

export class CreateTransactionDto {
  /** Integer paise. Direction carries the sign, never the amount. */
  @IsInt({ message: AMOUNT_MESSAGE })
  @Min(1, { message: AMOUNT_MESSAGE })
  @Max(MAX_AMOUNT_MINOR, {
    message: 'amountMinor is larger than this app can record',
  })
  amountMinor!: number;

  @IsIn(['EXPENSE', 'INCOME'])
  direction!: 'EXPENSE' | 'INCOME';

  /** YYYY-MM-DD; defaults to today (IST) when omitted. */
  @IsOptional()
  @Validate(TransactionDateConstraint)
  date?: string;

  @IsOptional()
  @IsString()
  categoryId?: string | null;

  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @MaxLength(200, { message: 'note must be 200 characters or fewer' })
  note?: string | null;

  /** Client-generated; a repeat of the same key returns the original row. */
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(64)
  clientRequestId?: string;

  /**
   * Story 12.1, read only while merchant memory is on: MEMORY when the person
   * confirmed a remembered category, USER (the default) when they chose it.
   */
  @IsOptional()
  @IsIn(['USER', 'MEMORY'])
  categorySource?: 'USER' | 'MEMORY';
}

/** Edit: any subset of these. Direction is deliberately absent and, with whitelist + forbidNonWhitelisted, is rejected. */
export class UpdateTransactionDto {
  @IsOptional()
  @IsInt({ message: AMOUNT_MESSAGE })
  @Min(1, { message: AMOUNT_MESSAGE })
  @Max(MAX_AMOUNT_MINOR, {
    message: 'amountMinor is larger than this app can record',
  })
  amountMinor?: number;

  @IsOptional()
  @Validate(TransactionDateConstraint)
  date?: string;

  /** Null moves the entry to uncategorised. */
  @IsOptional()
  @IsString()
  categoryId?: string | null;

  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @MaxLength(200, { message: 'note must be 200 characters or fewer' })
  note?: string | null;
}

const toNumber = ({ value }: { value: unknown }): unknown =>
  value === undefined || value === '' ? undefined : Number(value);

@ValidatorConstraint({ name: 'filterDate', async: false })
class FilterDateConstraint implements ValidatorConstraintInterface {
  validate(value: unknown) {
    return isCalendarDate(value);
  }

  defaultMessage() {
    return 'dates must be real calendar dates written as YYYY-MM-DD';
  }
}

export const SORTS = [
  'date_desc',
  'date_asc',
  'amount_desc',
  'amount_asc',
] as const;
export type TransactionSort = (typeof SORTS)[number];

export const TRANSACTION_KINDS = [
  'spending',
  'income',
  'investing',
  'transfer',
] as const;
export type TransactionKind = (typeof TRANSACTION_KINDS)[number];

export class ListTransactionsQueryDto {
  @IsOptional()
  @Transform(toNumber)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Transform(toNumber)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;

  /** Inclusive on both ends. */
  @IsOptional()
  @Validate(FilterDateConstraint)
  from?: string;

  @IsOptional()
  @Validate(FilterDateConstraint)
  to?: string;

  @IsOptional()
  @IsIn(['EXPENSE', 'INCOME'])
  direction?: 'EXPENSE' | 'INCOME';

  /**
   * What the entries count as (Story 10.2), which follows the category's
   * type: spending and income leave out investing and transfers, so a list
   * reached from Home's In or Out adds up to the figure it came from.
   */
  @IsOptional()
  @IsIn(TRANSACTION_KINDS)
  kind?: TransactionKind;

  @IsOptional()
  @IsString()
  categoryId?: string;

  /** Uncategorised is a filter value of its own, not the absence of one. */
  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  uncategorised?: boolean;

  /** Paise, inclusive. */
  @IsOptional()
  @Transform(toNumber)
  @IsInt()
  @Min(0)
  @Max(MAX_AMOUNT_MINOR)
  minAmountMinor?: number;

  @IsOptional()
  @Transform(toNumber)
  @IsInt()
  @Min(0)
  @Max(MAX_AMOUNT_MINOR)
  maxAmountMinor?: number;

  /** Free-text search across notes. */
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  q?: string;

  @IsOptional()
  @IsIn(SORTS)
  sort?: TransactionSort;
}

export class SuggestionsQueryDto {
  @IsOptional()
  @IsIn(['EXPENSE', 'INCOME'])
  direction?: 'EXPENSE' | 'INCOME';
}
