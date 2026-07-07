import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { GuardarRespuestaDto } from './dto/guardar-respuesta.dto';

@Injectable()
export class EncuestasService {
  constructor(private readonly prisma: PrismaService) {}

  iniciar(empresaId: number) {
    return this.prisma.diagnostico.create({ data: { empresaId } });
  }

  private async getDiagnosticoPorToken(token: string) {
    const diagnostico = await this.prisma.diagnostico.findUnique({
      where: { tokenContinuacion: token },
    });
    if (!diagnostico) throw new NotFoundException('Diagnóstico no encontrado');
    return diagnostico;
  }

  async guardarRespuesta(token: string, dto: GuardarRespuestaDto) {
    const diagnostico = await this.getDiagnosticoPorToken(token);
    const pregunta = await this.prisma.pregunta.findUniqueOrThrow({
      where: { id: dto.preguntaId },
    });

    const esBrecha =
      (dto.valorEscala !== undefined && dto.valorEscala <= 2) ||
      dto.valorCumplimiento === 'NO_CUMPLE';
    const esFortaleza =
      (dto.valorEscala !== undefined && dto.valorEscala >= 4) ||
      dto.valorCumplimiento === 'CUMPLE';

    return this.prisma.respuestaDiagnostico.upsert({
      where: {
        diagnosticoId_preguntaId: {
          diagnosticoId: diagnostico.id,
          preguntaId: dto.preguntaId,
        },
      },
      create: {
        diagnosticoId: diagnostico.id,
        preguntaId: dto.preguntaId,
        valorEscala: dto.valorEscala,
        valorCumplimiento: dto.valorCumplimiento,
        dimension: pregunta.dimension,
        esBrecha,
        esFortaleza,
      },
      update: {
        valorEscala: dto.valorEscala,
        valorCumplimiento: dto.valorCumplimiento,
        esBrecha,
        esFortaleza,
      },
    });
  }

  async obtenerProgreso(token: string) {
    const diagnostico = await this.getDiagnosticoPorToken(token);
    return this.prisma.respuestaDiagnostico.findMany({
      where: { diagnosticoId: diagnostico.id },
    });
  }

  // TODO: al completar la encuesta, calcular DimensionResultado y madurezGlobalPct
  async finalizar(token: string) {
    const diagnostico = await this.getDiagnosticoPorToken(token);
    return this.prisma.diagnostico.update({
      where: { id: diagnostico.id },
      data: { estado: 'COMPLETADO' },
    });
  }
}
