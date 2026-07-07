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

  // Convierte un % (0-100) al nivel 1-5 usado en todo el diagnóstico
  // (1 No existe ... 5 Consolidado). Aproximación por bandas de 20 puntos.
  private calcularNivel(porcentaje: number): number {
    return Math.min(5, Math.max(1, Math.ceil(porcentaje / 20)));
  }

  async finalizar(token: string) {
    const diagnostico = await this.getDiagnosticoPorToken(token);

    const respuestas = await this.prisma.respuestaDiagnostico.findMany({
      where: { diagnosticoId: diagnostico.id },
    });

    const dimensiones = [...new Set(respuestas.map((r) => r.dimension))];

    const resultados = dimensiones.map((dimension) => {
      const delDimension = respuestas.filter((r) => r.dimension === dimension);
      const escala = delDimension.filter((r) => r.valorEscala !== null);
      const cumplimiento = delDimension.filter(
        (r) => r.valorCumplimiento !== null && r.valorCumplimiento !== 'NA',
      );

      let porcentaje = 0;
      if (escala.length > 0) {
        const promedio =
          escala.reduce((suma, r) => suma + (r.valorEscala ?? 0), 0) /
          escala.length;
        porcentaje = (promedio / 5) * 100;
      } else if (cumplimiento.length > 0) {
        const cumple = cumplimiento.filter(
          (r) => r.valorCumplimiento === 'CUMPLE',
        ).length;
        porcentaje = (cumple / cumplimiento.length) * 100;
      }

      return { dimension, porcentaje, nivel: this.calcularNivel(porcentaje) };
    });

    await this.prisma.dimensionResultado.deleteMany({
      where: { diagnosticoId: diagnostico.id },
    });
    if (resultados.length > 0) {
      await this.prisma.dimensionResultado.createMany({
        data: resultados.map((r) => ({
          diagnosticoId: diagnostico.id,
          ...r,
        })),
      });
    }

    const madurezGlobalPct = resultados.length
      ? resultados.reduce((suma, r) => suma + r.porcentaje, 0) /
        resultados.length
      : 0;

    return this.prisma.diagnostico.update({
      where: { id: diagnostico.id },
      data: {
        estado: 'COMPLETADO',
        madurezGlobalPct,
        nivelGlobal: this.calcularNivel(madurezGlobalPct),
      },
    });
  }

  // Arma el payload que se le manda a Claude (perfil, madurez, brechas, fortalezas)
  // según el formato descrito en "Prompts_Generacion_Tres_Informes.docx", sección 1.1.
  async construirResumenDiagnostico(diagnosticoId: number) {
    const diagnostico = await this.prisma.diagnostico.findUniqueOrThrow({
      where: { id: diagnosticoId },
      include: { empresa: true, dimensionResultados: true },
    });

    const respuestas = await this.prisma.respuestaDiagnostico.findMany({
      where: { diagnosticoId },
      include: { pregunta: true },
    });

    const brechas = respuestas
      .filter((r) => r.esBrecha)
      .map((r) => ({
        dimension: r.dimension,
        subarea: r.pregunta.subarea,
        pregunta: r.pregunta.texto,
      }));

    const fortalezas = respuestas
      .filter((r) => r.esFortaleza)
      .map((r) => ({
        dimension: r.dimension,
        subarea: r.pregunta.subarea,
        pregunta: r.pregunta.texto,
      }));

    return {
      perfil: {
        razon_social: diagnostico.empresa.razonSocial,
        rut: diagnostico.empresa.rut,
        tamano: diagnostico.empresa.tamano,
        sector: diagnostico.empresa.sector,
        rubro: diagnostico.empresa.rubro,
        n_trabajadores: diagnostico.empresa.nTrabajadores,
        contacto: diagnostico.empresa.contacto,
        correo: diagnostico.empresa.correo,
      },
      madurez_global_pct: diagnostico.madurezGlobalPct,
      nivel_global: diagnostico.nivelGlobal,
      resultado_por_dimension: diagnostico.dimensionResultados.map((d) => ({
        dimension: d.dimension,
        porcentaje: d.porcentaje,
        nivel: d.nivel,
      })),
      brechas,
      fortalezas,
    };
  }
}
