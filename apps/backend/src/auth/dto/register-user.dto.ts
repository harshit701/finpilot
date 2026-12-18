import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { IsNewPassword } from './password.rules';

export class RegisterUserDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @IsNotEmpty()
  @MaxLength(254)
  email!: string;

  @IsNewPassword()
  password!: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  @Matches(/^[\p{L}\p{M}\s'-]+$/u, {
    message:
      'firstName may only contain letters, spaces, apostrophes, and hyphens',
  })
  firstName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  @Matches(/^[\p{L}\p{M}\s'-]+$/u, {
    message:
      'lastName may only contain letters, spaces, apostrophes, and hyphens',
  })
  lastName?: string;
}
