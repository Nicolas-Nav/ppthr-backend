import {
  IsEmail,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MinLength,
} from 'class-validator';
import { RolUsuario } from '@prisma/client';

export class CrearUsuarioDto {
  @IsString()
  @IsNotEmpty()
  nombre!: string;

  @IsEmail()
  correo!: string;

  @IsString()
  @MinLength(8)
  password!: string;

  @IsEnum(RolUsuario)
  rol!: RolUsuario;

  // Obligatorio si rol = EMPRESA, no debe venir si rol = ADMIN
  // (se valida en el service, ya que depende del valor de "rol").
  @IsOptional()
  @IsInt()
  clienteSuiteId?: number;
}
