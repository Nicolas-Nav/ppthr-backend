import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { ClaudeService } from '../claude/claude.service';
import { ActualizarMarcoEstrategicoDto } from './dto/actualizar-marco-estrategico.dto';

@Injectable()
export class MarcoEstrategicoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly claudeService: ClaudeService,
  ) {}

  obtenerPorClienteSuite(clienteSuiteId: number) {
    return this.prisma.marcoEstrategico.findUnique({
      where: { clienteSuiteId },
    });
  }

  // Es un documento vivo (1:1 con ClienteSuite): se crea la primera vez que
  // se guarda y después se va actualizando, nunca se crea una fila nueva.
  actualizar(clienteSuiteId: number, dto: ActualizarMarcoEstrategicoDto) {
    const datos = dto as Prisma.MarcoEstrategicoUncheckedCreateInput;
    return this.prisma.marcoEstrategico.upsert({
      where: { clienteSuiteId },
      create: { ...datos, clienteSuiteId },
      update: { ...datos, ultimaEdicion: new Date() },
    });
  }

  // Revisión de coherencia con IA (botón "🤖 Revisar coherencia con IA" del
  // frontend) — revisa el borrador que manda el cliente, no necesariamente
  // lo que ya está guardado, así que no lee de la base.
  async revisarConIA(datosMarco: Record<string, unknown>) {
    const respuesta =
      await this.claudeService.revisarMarcoEstrategico(datosMarco);
    return { review: this.claudeService.extraerTexto(respuesta) };
  }
}
