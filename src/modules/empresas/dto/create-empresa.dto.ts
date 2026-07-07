import { IsEmail, IsInt, IsNotEmpty, IsString, Min } from 'class-validator';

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

  @IsString()
  @IsNotEmpty()
  region!: string;
}
