import { IsEnum, IsInt, IsOptional, Max, Min } from 'class-validator';
import { ValorCumplimiento } from '@prisma/client';

export class GuardarRespuestaDto {
  @IsInt()
  preguntaId!: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5)
  valorEscala?: number;

  @IsOptional()
  @IsEnum(ValorCumplimiento)
  valorCumplimiento?: ValorCumplimiento;
}
