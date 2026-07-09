import {
  IsEmail,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';

export class CreateEmpresaDto {
  @IsString()
  @IsNotEmpty()
  razonSocial!: string;

  @IsString()
  @IsNotEmpty()
  rut!: string;

  @IsString()
  @IsNotEmpty()
  tamano!: string;

  @IsString()
  @IsNotEmpty()
  sector!: string;

  @IsString()
  @IsNotEmpty()
  rubro!: string;

  @IsInt()
  @Min(1)
  nTrabajadores!: number;

  @IsString()
  @IsNotEmpty()
  contacto!: string;

  @IsEmail()
  correo!: string;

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
