import { ForbiddenException, Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { ClaudeService } from '../claude/claude.service';
import { ActualizarMarcoEstrategicoDto } from './dto/actualizar-marco-estrategico.dto';
import type { JwtPayload } from '../auth/jwt.strategy';

@Injectable()
export class MarcoEstrategicoService {
  private readonly logger = new Logger(MarcoEstrategicoService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly claudeService: ClaudeService,
  ) {}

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

  // ── Borrador libre (página pública, sin login), por token de navegador ──
  // Cada navegador guarda su marco como un blob JSON identificado por token.
  // Provisional: más adelante se migra al MarcoEstrategico real del cliente.
  async obtenerLibre(token: string) {
    const fila = await this.prisma.marcoLibre.findUnique({ where: { token } });
    return fila?.contenido ?? null;
  }

  async guardarLibre(token: string, contenido: Prisma.InputJsonValue) {
    const fila = await this.prisma.marcoLibre.upsert({
      where: { token },
      create: { token, contenido },
      update: { contenido },
    });
    return fila.contenido;
  }

  // Es un documento vivo (1:1 con ClienteSuite): se crea la primera vez que
  // se guarda y después se va actualizando, nunca se crea una fila nueva.
  actualizar(
    clienteSuiteId: number,
    dto: ActualizarMarcoEstrategicoDto,
    user: JwtPayload,
  ) {
    this.assertPropietario(user, clienteSuiteId);
    const datos = dto as Prisma.MarcoEstrategicoUncheckedCreateInput;
    return this.prisma.marcoEstrategico.upsert({
      where: { clienteSuiteId },
      create: { ...datos, clienteSuiteId },
      update: { ...datos, ultimaEdicion: new Date() },
    });
  }

  // Revisión de coherencia con IA (botón "🤖 Revisar coherencia con IA" del
  // frontend) — revisa el borrador que manda el cliente, no necesariamente
  // lo que ya está guardado, así que no lee de la base. Si Claude falla (sin
  // crédito, sin key, etc.), no se cae el endpoint: se avisa igual que en
  // finalizar() de EncuestasService.
  async revisarConIA(datosMarco: Record<string, unknown>) {
    try {
      const respuesta =
        await this.claudeService.revisarMarcoEstrategico(datosMarco);
      return { review: this.claudeService.extraerTexto(respuesta) };
    } catch (error) {
      this.logger.warn(
        `No se pudo revisar el Marco Estratégico con IA: ${error instanceof Error ? error.message : error}`,
      );
      return {
        review:
          'La revisión con IA no está disponible por ahora. Guíate con las alertas del formulario mientras tanto.',
      };
    }
  }
}
