import { Transform } from 'class-transformer';
import { IsIn, IsString, MaxLength, MinLength } from 'class-validator';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class MerchantSuggestionQueryDto {
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  text!: string;

  @IsIn(['EXPENSE', 'INCOME'])
  direction!: 'EXPENSE' | 'INCOME';
}

export class RememberMerchantDto {
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  merchantKey!: string;

  @IsIn(['EXPENSE', 'INCOME'])
  direction!: 'EXPENSE' | 'INCOME';

  @IsString()
  categoryId!: string;
}

export class ForgetMerchantDto {
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  merchantKey!: string;

  @IsIn(['EXPENSE', 'INCOME'])
  direction!: 'EXPENSE' | 'INCOME';
}
