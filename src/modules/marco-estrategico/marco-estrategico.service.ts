import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ActualizarMarcoEstrategicoDto,
  MAX_ITEMS,
  MAX_LINEA,
} from './dto/actualizar-marco-estrategico.dto';
import type { JwtPayload } from '../auth/jwt.strategy';

@Injectable()
export class MarcoEstrategicoService {
  constructor(private readonly prisma: PrismaService) {}

  // Un usuario EMPRESA solo puede ver/editar su propio Marco Estratégico.
  private assertPropietario(user: JwtPayload, clienteSuiteId: number) {
    if (user.rol === 'EMPRESA' && user.clienteSuiteId !== clienteSuiteId) {
      throw new ForbiddenException('No tienes acceso a este recurso');
    }
  }

  obtenerPorClienteSuite(clienteSuiteId: number, user: JwtPayload) {
    this.assertPropietario(user, clienteSuiteId);
    return this.prisma.marcoEstrategico.findUnique({
      where: { clienteSuiteId },
    });
  }

  // Es un documento vivo (1:1 con ClienteSuite): se crea la primera vez que
  // se guarda y después se va actualizando, nunca se crea una fila nueva.
  actualizar(
    clienteSuiteId: number,
    dto: ActualizarMarcoEstrategicoDto,
    user: JwtPayload,
  ) {
    this.assertPropietario(user, clienteSuiteId);
    validarPuenteMap(dto.puenteRrhh);
    const datos = dto as Prisma.MarcoEstrategicoUncheckedCreateInput;
    return this.prisma.marcoEstrategico.upsert({
      where: { clienteSuiteId },
      create: { ...datos, clienteSuiteId },
      update: { ...datos, ultimaEdicion: new Date() },
    });
  }
}

/**
 * Valida `puenteRrhh.map`, que es lo único del Marco que class-validator no
 * puede recorrer solo: las claves son el texto de cada objetivo (las escribe
 * el usuario), así que es un diccionario y no una clase con campos fijos, y
 * `@ValidateNested` no entra ahí. Sin esto, `map` sería el agujero por donde
 * vuelve a colarse cualquier estructura después de haber tipado los otros
 * siete campos (F-07).
 */
function validarPuenteMap(puente?: { map?: unknown }): void {
  if (!puente?.map) return;
  const mal = (motivo: string) =>
    new BadRequestException(`puenteRrhh.map: ${motivo}`);

  const entradas = Object.entries(puente.map as Record<string, unknown>);
  if (entradas.length > MAX_ITEMS) {
    throw mal(`no puede tener más de ${MAX_ITEMS} objetivos`);
  }

  for (const [objetivo, item] of entradas) {
    if (objetivo.length > MAX_LINEA) {
      throw mal(`el objetivo excede ${MAX_LINEA} caracteres`);
    }
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      throw mal(`"${objetivo}" debe ser un objeto`);
    }
    // `cap` (una sola capacidad, string) es la forma anterior a que fueran
    // varias. Se sigue aceptando porque el frontend la normaliza al cargar y
    // hay Marcos guardados con ella; validada, no reabre nada.
    const { caps, areas, cap, ...sobrantes } = item as Record<string, unknown>;
    if (Object.keys(sobrantes).length > 0) {
      throw mal(`"${objetivo}" solo admite caps y areas`);
    }
    if (
      cap !== undefined &&
      (typeof cap !== 'string' || cap.length > MAX_LINEA)
    ) {
      throw mal(`"${objetivo}".cap debe ser un texto de hasta ${MAX_LINEA}`);
    }
    for (const [campo, lista] of [
      ['caps', caps],
      ['areas', areas],
    ] as const) {
      if (lista === undefined) continue;
      if (!Array.isArray(lista) || lista.length > MAX_ITEMS) {
        throw mal(
          `"${objetivo}".${campo} debe ser una lista de hasta ${MAX_ITEMS}`,
        );
      }
      if (lista.some((x) => typeof x !== 'string' || x.length > MAX_LINEA)) {
        throw mal(
          `"${objetivo}".${campo} solo admite textos de hasta ${MAX_LINEA} caracteres`,
        );
      }
    }
  }
}
