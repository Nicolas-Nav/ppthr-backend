import { IsNotEmpty, IsString } from 'class-validator';
import { PasswordFuerte } from '../../../common/validators/password-fuerte.decorator';

// El cliente define su contraseña con el token recibido por correo.
export class ActivarUsuarioDto {
  @IsString()
  @IsNotEmpty()
  token!: string;

  @PasswordFuerte()
  password!: string;
}
