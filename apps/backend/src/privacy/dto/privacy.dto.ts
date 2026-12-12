import { IsIn, IsOptional, IsString } from 'class-validator';

export class AcceptConsentDto {
  @IsString()
  version!: string;
}

export class DeleteAccountDto {
  /** Must be the word DELETE, typed out, so a stray click cannot erase an account. */
  @IsString()
  confirmation!: string;
}

export class ExportQueryDto {
  @IsOptional()
  @IsIn(['json', 'csv'])
  format?: 'json' | 'csv';
}
