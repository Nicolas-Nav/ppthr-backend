import { IsOptional, IsString } from 'class-validator';

export class ActualizarMarcoEstrategicoDto {
  @IsOptional()
  @IsString()
  proposito?: string;

  @IsOptional()
  @IsString()
  mision?: string;

  @IsOptional()
  @IsString()
  vision?: string;

  @IsOptional()
  @IsString()
  propuestaValor?: string;

  // Los siguientes son contenido flexible (listas de checkboxes + texto
  // libre que el usuario va acumulando en el frontend), por eso quedan como
  // JSON sin una forma fija.
  @IsOptional()
  foda?: unknown;

  @IsOptional()
  valores?: unknown;

  @IsOptional()
  objetivos?: unknown;

  @IsOptional()
  estrategias?: unknown;

  @IsOptional()
  iniciativas?: unknown;

  @IsOptional()
  kpis?: unknown;

  @IsOptional()
  seguimiento?: unknown;

  // { map: { [objetivo]: { caps: string[], areas: string[] } }, evp: string }
  @IsOptional()
  puenteRrhh?: unknown;
}
