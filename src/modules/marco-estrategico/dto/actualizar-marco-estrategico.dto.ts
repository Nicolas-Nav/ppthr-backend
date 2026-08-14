import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';

/**
 * Topes de tamaño del Marco Estratégico (F-07).
 *
 * Antes los ocho campos JSON eran `unknown`: se guardaba tal cual lo que
 * llegara, con cualquier forma y profundidad. Hoy no hay XSS (React escapa y
 * no se usa dangerouslySetInnerHTML en ninguna parte), pero estos textos ya
 * viajan al PDF y al PPTX, y la fila puede crecer sin límite porque el
 * autosave manda el documento entero cada vez.
 *
 * Los números salen de lo que el frontend permite escribir, con holgura: un
 * Marco real tiene ~5 objetivos y ~6 valores, no 40. No están para apretar al
 * usuario sino para que exista un techo.
 */
const MAX_LINEA = 500;
const MAX_TEXTO = 4000;
const MAX_ITEMS = 40;

/** Un valor de la cultura: el nombre y la conducta observable que lo prueba. */
class ValorDto {
  @IsString()
  @MaxLength(MAX_LINEA)
  nombre!: string;

  @IsString()
  @MaxLength(MAX_TEXTO)
  conducta!: string;
}

class FodaDto {
  @IsArray()
  @ArrayMaxSize(MAX_ITEMS)
  @IsString({ each: true })
  @MaxLength(MAX_LINEA, { each: true })
  fortalezas!: string[];

  @IsArray()
  @ArrayMaxSize(MAX_ITEMS)
  @IsString({ each: true })
  @MaxLength(MAX_LINEA, { each: true })
  oportunidades!: string[];

  @IsArray()
  @ArrayMaxSize(MAX_ITEMS)
  @IsString({ each: true })
  @MaxLength(MAX_LINEA, { each: true })
  debilidades!: string[];

  @IsArray()
  @ArrayMaxSize(MAX_ITEMS)
  @IsString({ each: true })
  @MaxLength(MAX_LINEA, { each: true })
  amenazas!: string[];

  @IsString()
  @MaxLength(MAX_TEXTO)
  desafio!: string;
}

/** Lo que un objetivo necesita: capacidades a construir y áreas de RR.HH. */
class ItemPuenteDto {
  @IsArray()
  @ArrayMaxSize(MAX_ITEMS)
  @IsString({ each: true })
  @MaxLength(MAX_LINEA, { each: true })
  caps!: string[];

  @IsArray()
  @ArrayMaxSize(MAX_ITEMS)
  @IsString({ each: true })
  @MaxLength(MAX_LINEA, { each: true })
  areas!: string[];
}

/**
 * Puente Estrategia → Personas. `map` va indexado por el texto del objetivo,
 * así que las claves son libres (las escribe el usuario) pero cada valor sí
 * tiene forma fija. `@ValidateNested` no sabe recorrer un diccionario, por eso
 * el contenido se valida a mano en el service.
 */
class PuenteRrhhDto {
  @IsObject()
  map!: Record<string, ItemPuenteDto>;

  @IsString()
  @MaxLength(MAX_TEXTO)
  evp!: string;
}

export class ActualizarMarcoEstrategicoDto {
  @IsOptional()
  @IsString()
  @MaxLength(MAX_TEXTO)
  proposito?: string;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_TEXTO)
  mision?: string;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_TEXTO)
  vision?: string;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_TEXTO)
  propuestaValor?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => FodaDto)
  foda?: FodaDto;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_ITEMS)
  @ValidateNested({ each: true })
  @Type(() => ValorDto)
  valores?: ValorDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_ITEMS)
  @IsString({ each: true })
  @MaxLength(MAX_LINEA, { each: true })
  objetivos?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_ITEMS)
  @IsString({ each: true })
  @MaxLength(MAX_LINEA, { each: true })
  estrategias?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_ITEMS)
  @IsString({ each: true })
  @MaxLength(MAX_LINEA, { each: true })
  iniciativas?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_ITEMS)
  @IsString({ each: true })
  @MaxLength(MAX_LINEA, { each: true })
  kpis?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_ITEMS)
  @IsString({ each: true })
  @MaxLength(MAX_LINEA, { each: true })
  seguimiento?: string[];

  @IsOptional()
  @ValidateNested()
  @Type(() => PuenteRrhhDto)
  puenteRrhh?: PuenteRrhhDto;
}

export { MAX_ITEMS, MAX_LINEA, ItemPuenteDto };
