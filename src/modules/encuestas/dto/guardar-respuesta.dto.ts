import { IsEnum, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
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

  // Respuesta cruda de preguntas FACTUAL (booleana: "si"/"no"/"na",
  // selección: el texto de la opción elegida, o numérica: un número como texto).
  @IsOptional()
  @IsString()
  valorFactual?: string;
}
