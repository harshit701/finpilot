import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { IsNewPassword } from './password.rules';

export class ConfirmResetDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(256)
  token!: string;

  @IsNewPassword()
  password!: string;
}
