import { Injectable, Logger } from '@nestjs/common';
import { AccionAuditoria } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

export interface RegistrarAuditoriaInput {
  usuarioId: number | null;
  clienteSuiteId: number | null;
  accion: AccionAuditoria;
  recurso: string;
  recursoId?: string;
  ip?: string;
}

@Injectable()
export class AuditoriaService {
  private readonly logger = new Logger('Auditoria');

  constructor(private readonly prisma: PrismaService) {}

  async registrar(input: RegistrarAuditoriaInput): Promise<void> {
    try {
      await this.prisma.registroAuditoria.create({ data: input });
    } catch (error) {
      this.logger.error('No se pudo escribir el registro de auditoría', error);
    }
  }
}
