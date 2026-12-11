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
import { isCalendarDate } from '../../common/calendar';

const toNumber = ({ value }: { value: unknown }): unknown =>
  value === undefined || value === '' ? undefined : Number(value);

@ValidatorConstraint({ name: 'calendarDate', async: false })
class CalendarDate implements ValidatorConstraintInterface {
  validate(value: unknown) {
    return isCalendarDate(value);
  }
  defaultMessage(args: ValidationArguments) {
    return `${args.property} is not a real calendar date. Write it as YYYY-MM-DD`;
  }
}

export class RowsQueryDto {
  @IsOptional()
  @IsIn(['all', 'attention', 'duplicates', 'excluded', 'ready', 'import'])
  view?: 'all' | 'attention' | 'duplicates' | 'excluded' | 'ready' | 'import';

  @IsOptional()
  @Transform(toNumber)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Transform(toNumber)
  @IsInt()
  @Min(1)
  @Max(200)
  pageSize?: number;
}

export class GroupsQueryDto {
  @IsOptional()
  @Transform(toNumber)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Transform(toNumber)
  @IsInt()
  @Min(1)
  @Max(100000)
  pageSize?: number;
}

/** A correction to one staged row. The amount is text so it is read exactly. */
export class PatchRowDto {
  @IsOptional()
  @Validate(CalendarDate)
  date?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  amount?: string;

  @IsOptional()
  @IsIn(['EXPENSE', 'INCOME'])
  direction?: 'EXPENSE' | 'INCOME';

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @IsOptional()
  @IsBoolean()
  excluded?: boolean;

  @IsOptional()
  @IsBoolean()
  notDuplicate?: boolean;

  /** Null clears the category. */
  @IsOptional()
  @IsString()
  categoryId?: string | null;
}

export class BulkDuplicatesDto {
  @IsIn(['skip_all', 'add_all'])
  action!: 'skip_all' | 'add_all';

  @IsOptional()
  @Validate(CalendarDate)
  from?: string;

  @IsOptional()
  @Validate(CalendarDate)
  to?: string;
}

/** Body of POST /imports/:id/reverse. */
export class ReverseDto {
  /** Required when some of the entries were edited after the import. */
  @IsOptional()
  @IsBoolean()
  acknowledgeEdited?: boolean;
}

export class AssignGroupDto {
  @IsString()
  @MaxLength(200)
  groupKey!: string;

  @IsIn(['EXPENSE', 'INCOME'])
  direction!: 'EXPENSE' | 'INCOME';

  /** Null removes the category from every row in the group. */
  @IsOptional()
  @IsString()
  categoryId!: string | null;
}
