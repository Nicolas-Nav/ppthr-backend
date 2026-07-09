import { IsEnum, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { ValorCumplimiento } from '@prisma/client';

export class GuardarRespuestaDto {
  @IsInt()
  preguntaId!: number;

  // 1-5 para estiloEscala UNO_A_CINCO, o 0/3/5 para SI_PARCIAL_NO (No/Parcial/Sí)
  // — el rango exacto permitido se valida en el service según el estilo de
  // cada pregunta.
  @IsOptional()
  @IsInt()
  @Min(0)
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
