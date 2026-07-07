import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { InformesService } from '../informes/informes.service';
import { CorreosService } from '../correos/correos.service';
import { GuardarRespuestaDto } from './dto/guardar-respuesta.dto';

@Injectable()
export class EncuestasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly informesService: InformesService,
    private readonly correosService: CorreosService,
  ) {}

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

  // Trae el diagnóstico completo (estado, empresa, puntajes) — lo usa el
  // frontend para decidir si mostrar "seguir encuesta" o "ver resultados".
  async obtenerDiagnostico(token: string) {
    const diagnostico = await this.getDiagnosticoPorToken(token);
    return this.prisma.diagnostico.findUnique({
      where: { id: diagnostico.id },
      include: { empresa: true, dimensionResultados: true },
    });
  }

  async guardarRespuesta(token: string, dto: GuardarRespuestaDto) {
    const diagnostico = await this.getDiagnosticoPorToken(token);
    const pregunta = await this.prisma.pregunta.findUniqueOrThrow({
      where: { id: dto.preguntaId },
    });

    if (pregunta.tipoRespuesta === 'ESCALA_1_5') {
      if (dto.valorEscala === undefined) {
        throw new BadRequestException(
          'Esta pregunta requiere valorEscala (1-5)',
        );
      }
      if (dto.valorCumplimiento !== undefined) {
        throw new BadRequestException(
          'Esta pregunta no acepta valorCumplimiento',
        );
      }
    } else {
      if (dto.valorCumplimiento === undefined) {
        throw new BadRequestException(
          'Esta pregunta requiere valorCumplimiento',
        );
      }
      if (dto.valorEscala !== undefined) {
        throw new BadRequestException('Esta pregunta no acepta valorEscala');
      }
    }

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

  // Banco completo de 292 preguntas cruzado con lo ya respondido — permite
  // retomar la encuesta pre-rellenada y mostrar el % de avance en vivo,
  // global y por dimensión.
  async obtenerProgreso(token: string) {
    const diagnostico = await this.getDiagnosticoPorToken(token);

    const [preguntas, respuestas] = await Promise.all([
      this.prisma.pregunta.findMany({
        orderBy: [{ dimension: 'asc' }, { orden: 'asc' }],
      }),
      this.prisma.respuestaDiagnostico.findMany({
        where: { diagnosticoId: diagnostico.id },
      }),
    ]);

    const respuestaPorPregunta = new Map(
      respuestas.map((r) => [r.preguntaId, r]),
    );

    const preguntasConEstado = preguntas.map((pregunta) => {
      const respuesta = respuestaPorPregunta.get(pregunta.id);
      return {
        ...pregunta,
        respondida: !!respuesta,
        valorEscala: respuesta?.valorEscala ?? null,
        valorCumplimiento: respuesta?.valorCumplimiento ?? null,
      };
    });

    const porDimension = new Map<
      string,
      { total: number; respondidas: number }
    >();
    for (const p of preguntasConEstado) {
      const acumulado = porDimension.get(p.dimension) ?? {
        total: 0,
        respondidas: 0,
      };
      acumulado.total += 1;
      if (p.respondida) acumulado.respondidas += 1;
      porDimension.set(p.dimension, acumulado);
    }

    const dimensiones = [...porDimension.entries()].map(
      ([dimension, { total, respondidas }]) => ({
        dimension,
        totalPreguntas: total,
        totalRespondidas: respondidas,
        porcentajeAvance: Math.round((respondidas / total) * 100),
        preguntas: preguntasConEstado.filter((p) => p.dimension === dimension),
      }),
    );

    const totalPreguntas = preguntas.length;
    const totalRespondidas = respuestas.length;

    return {
      totalPreguntas,
      totalRespondidas,
      porcentajeAvance: totalPreguntas
        ? Math.round((totalRespondidas / totalPreguntas) * 100)
        : 0,
      dimensiones,
    };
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

    const diagnosticoActualizado = await this.prisma.diagnostico.update({
      where: { id: diagnostico.id },
      data: {
        estado: 'COMPLETADO',
        madurezGlobalPct,
        nivelGlobal: this.calcularNivel(madurezGlobalPct),
      },
      include: { empresa: true },
    });

    // Al completar: se genera el Informe Ejecutivo (gratis) y se avisa por correo,
    // tal como lo describe el Brief Técnico (sección 7 y 11).
    await this.informesService.generar(diagnosticoActualizado.id, 'EJECUTIVO');
    await this.correosService.avisoEncuestaCompletada(
      diagnosticoActualizado.empresa.correo,
      diagnosticoActualizado.empresa.razonSocial,
    );

    return diagnosticoActualizado;
  }
}
