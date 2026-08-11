import {
  IsEmail,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import { RutValido } from '../../../common/validators/rut-valido.decorator';

// Actualización parcial (PATCH): todos los campos son opcionales, pero si
// vienen deben cumplir las mismas reglas que en la creación.
export class UpdateEmpresaDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  razonSocial?: string;

  @IsOptional()
  @RutValido()
  rut?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  tamano?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  sector?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  rubro?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  nTrabajadores?: number;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  contacto?: string;

  @IsOptional()
  @IsEmail()
  correo?: string;

  @IsOptional()
  @IsString()
  telefono?: string;

  @IsOptional()
  @IsString()
  areaServicio?: string;

  @IsOptional()
  @IsString()
  industriaCliente?: string;

  @IsOptional()
  @IsString()
  region?: string;
}
