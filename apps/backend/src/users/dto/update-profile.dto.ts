import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

/** Upper bounds for the profile numbers; "sane", not a business rule. */
export const MAX_MONTHLY_INCOME_MINOR = 1_000_000_000; // 1 crore rupees
export const MAX_DEPENDANTS = 20;

/**
 * Any subset of profile fields. `null` clears an optional field, while an
 * absent key leaves it untouched; `dependants: 0` (a stated fact) is
 * deliberately different from `null` (unknown).
 */
export class UpdateProfileDto {
  @IsOptional()
  @IsString()
  @MaxLength(50)
  @Matches(/^[\p{L}\p{M}\s'-]+$/u, {
    message:
      'firstName may only contain letters, spaces, apostrophes, and hyphens',
  })
  firstName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  @Matches(/^[\p{L}\p{M}\s'-]+$/u, {
    message:
      'lastName may only contain letters, spaces, apostrophes, and hyphens',
  })
  lastName?: string | null;

  /** Integer paise, never rupees as a float. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_MONTHLY_INCOME_MINOR)
  monthlyIncomeMinor?: number | null;

  @IsOptional()
  @IsIn(['REGULAR', 'IRREGULAR'])
  incomeRegularity?: 'REGULAR' | 'IRREGULAR' | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_DEPENDANTS)
  dependants?: number | null;

  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : (value as unknown),
  )
  @IsEmail()
  @MaxLength(254)
  email?: string;

  /** Required whenever `email` is present. */
  @ValidateIf((o: UpdateProfileDto) => o.email !== undefined)
  @IsString()
  @MaxLength(64)
  currentPassword?: string;
}
