import { IsNotEmpty, IsString, MinLength } from 'class-validator';

// El cliente define su contraseña con el token recibido por correo.
export class ActivarUsuarioDto {
  @IsString()
  @IsNotEmpty()
  token!: string;

  @IsString()
  @MinLength(8, { message: 'La contraseña debe tener al menos 8 caracteres.' })
  password!: string;
}
