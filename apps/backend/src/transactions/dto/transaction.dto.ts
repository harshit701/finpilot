import { Transform } from 'class-transformer';
import {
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
}

export class ListTransactionsQueryDto {
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}

export class SuggestionsQueryDto {
  @IsOptional()
  @IsIn(['EXPENSE', 'INCOME'])
  direction?: 'EXPENSE' | 'INCOME';
}
