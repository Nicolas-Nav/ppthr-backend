import { IsEmail, IsInt, IsOptional, IsString } from 'class-validator';

export class CrearClienteSuiteDto {
  @IsInt()
  empresaId!: number;

  // Por defecto se copian de la Empresa (razón social, rut, contacto, correo);
  // estos dos se pueden pisar si el contacto real del cliente ya cambió.
  @IsOptional()
  @IsString()
  contacto?: string;

  @IsOptional()
  @IsEmail()
  correo?: string;
}
