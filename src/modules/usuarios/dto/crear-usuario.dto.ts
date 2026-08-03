import {
  IsEmail,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';
import { RolUsuario } from '@prisma/client';
import { PasswordFuerte } from '../../../common/validators/password-fuerte.decorator';

export class CrearUsuarioDto {
  @IsString()
  @IsNotEmpty()
  nombre!: string;

  @IsEmail()
  correo!: string;

  @PasswordFuerte()
  password!: string;

  @IsEnum(RolUsuario)
  rol!: RolUsuario;

  // Obligatorio si rol = EMPRESA, no debe venir si rol = ADMIN
  // (se valida en el service, ya que depende del valor de "rol").
  @IsOptional()
  @IsInt()
  clienteSuiteId?: number;
}
