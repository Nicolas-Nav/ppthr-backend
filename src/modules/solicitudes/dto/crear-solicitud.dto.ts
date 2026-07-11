import { IsEnum, IsInt, IsNumber, IsPositive } from 'class-validator';
import { TipoServicio } from '@prisma/client';

export class CrearSolicitudDto {
  @IsInt()
  empresaId!: number;

  @IsEnum(TipoServicio)
  tipoServicio!: TipoServicio;

  @IsNumber()
  @IsPositive()
  montoUf!: number;
}
