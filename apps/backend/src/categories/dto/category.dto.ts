import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

const HEX_COLOUR = /^#[0-9a-fA-F]{6}$/;

export class CreateCategoryDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'name must not be empty' })
  @MaxLength(40)
  name!: string;

  @IsIn(['EXPENSE', 'INCOME', 'INVESTING', 'TRANSFER'])
  type!: 'EXPENSE' | 'INCOME' | 'INVESTING' | 'TRANSFER';

  @IsOptional()
  @IsString()
  @MaxLength(16)
  icon?: string;

  @IsOptional()
  @Matches(HEX_COLOUR, { message: 'colour must be a hex value like #3e7bd4' })
  colour?: string;
}

/** Type is deliberately absent: it cannot change after creation. */
export class UpdateCategoryDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'name must not be empty' })
  @MaxLength(40)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  icon?: string | null;

  @IsOptional()
  @Matches(HEX_COLOUR, { message: 'colour must be a hex value like #3e7bd4' })
  colour?: string | null;
}

export class DeleteCategoryQueryDto {
  @IsOptional()
  @IsString()
  reassignTo?: string;

  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  uncategorise?: boolean;
}
