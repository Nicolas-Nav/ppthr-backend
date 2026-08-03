import { IsNotEmpty, IsString } from 'class-validator';
import { PasswordFuerte } from '../../../common/validators/password-fuerte.decorator';

// El cliente define una contraseña nueva con el token de "recuperar contraseña".
export class RestablecerPasswordDto {
  @IsString()
  @IsNotEmpty()
  token!: string;

  @PasswordFuerte()
  password!: string;
}
