import { IsIn } from 'class-validator';

// Módulos de la Suite que se registran para el reporte de uso (G).
export const MODULOS_SUITE = [
  'portada',
  'dimension',
  'marco',
  'mi-diagnostico',
  'mis-informes',
] as const;

export class RegistrarEventoDto {
  @IsIn(MODULOS_SUITE)
  modulo!: (typeof MODULOS_SUITE)[number];
}
