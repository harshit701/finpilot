import { applyDecorators } from '@nestjs/common';
import {
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export const MIN_PASSWORD_LENGTH = 10;

/** The password rules shared by registration and password reset. */
export function IsNewPassword() {
  return applyDecorators(
    IsString(),
    IsNotEmpty(),
    MinLength(MIN_PASSWORD_LENGTH, {
      message: `password must be at least ${MIN_PASSWORD_LENGTH} characters long`,
    }),
    MaxLength(64),
    Matches(/[A-Z]/, {
      message: 'password must contain at least one uppercase letter',
    }),
    Matches(/[a-z]/, {
      message: 'password must contain at least one lowercase letter',
    }),
    Matches(/[0-9]/, { message: 'password must contain at least one digit' }),
    Matches(/[^A-Za-z0-9]/, {
      message: 'password must contain at least one special character',
    }),
  );
}
