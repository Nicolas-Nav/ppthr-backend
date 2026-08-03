import { IsEmail } from 'class-validator';

// Pide el link de recuperación por correo. No revela si la cuenta existe:
// el service siempre responde ok (ver UsuariosService.recuperar()).
export class RecuperarPasswordDto {
  @IsEmail()
  correo!: string;
}
