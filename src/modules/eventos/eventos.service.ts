import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class EventosService {
  constructor(private readonly prisma: PrismaService) {}

  // Registra que un cliente abrió un módulo de la Suite (fire-and-forget desde
  // el frontend). Solo se guarda el módulo y el cliente, para el reporte G.
  async registrar(modulo: string, clienteSuiteId: number | null) {
    await this.prisma.eventoUso.create({ data: { modulo, clienteSuiteId } });
    return { ok: true };
  }
}
