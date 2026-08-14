import { IsEmail, IsString, Length } from 'class-validator';
import { LARGO_CODIGO } from '../mfa';

export class VerificarMfaDto {
  @IsEmail({}, { message: 'Correo inválido' })
  correo!: string;

  @IsString()
  @Length(LARGO_CODIGO, LARGO_CODIGO, {
    message: `El código tiene ${LARGO_CODIGO} dígitos`,
  })
  codigo!: string;
}
