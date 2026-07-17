import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

export interface Conteo {
  label: string;
  n: number;
}

// Panel interno de PPT HR (SEG-04 / Ley 21.719): SOLO datos agregados y
// anonimizados — nunca se devuelve una empresa identificable. Fase 1 del doc
// "Reportes_Internos_Indicadores_Administrador": Cartera (A), Madurez (B) y
// Conversión (F). Brechas / benchmarking / uso (C, D, E, G) quedan para cuando
// haya volumen.
@Injectable()
export class ReportesService {
  constructor(private readonly prisma: PrismaService) {}

  private aConteos(
    filas: Array<{ _count: { _all: number } }>,
    campo: string,
  ): Conteo[] {
    return filas
      .map((f) => ({
        label: String((f as Record<string, unknown>)[campo] ?? '—'),
        n: f._count._all,
      }))
      .sort((a, b) => b.n - a.n);
  }

  async resumen() {
    const [
      totalEmpresas,
      totalClientesSuite,
      porTamano,
      porSector,
      porRegion,
      completados,
      iniciados,
      avgMadurez,
      porNivelRaw,
      porDimensionRaw,
      totalSolicitudes,
      ingresos,
    ] = await Promise.all([
      this.prisma.empresa.count(),
      this.prisma.clienteSuite.count(),
      this.prisma.empresa.groupBy({ by: ['tamano'], _count: { _all: true } }),
      this.prisma.empresa.groupBy({ by: ['sector'], _count: { _all: true } }),
      this.prisma.empresa.groupBy({ by: ['region'], _count: { _all: true } }),
      this.prisma.diagnostico.count({ where: { estado: 'COMPLETADO' } }),
      // "Iniciados" = empezó a responder (INICIADO) o terminó (COMPLETADO);
      // FORMULARIO es solo dejó los datos, aún no responde.
      this.prisma.diagnostico.count({
        where: { estado: { in: ['INICIADO', 'COMPLETADO'] } },
      }),
      this.prisma.diagnostico.aggregate({
        where: { estado: 'COMPLETADO' },
        _avg: { madurezGlobalPct: true },
      }),
      this.prisma.diagnostico.groupBy({
        by: ['nivelGlobal'],
        where: { estado: 'COMPLETADO', nivelGlobal: { not: null } },
        _count: { _all: true },
      }),
      this.prisma.dimensionResultado.groupBy({
        by: ['dimension'],
        _avg: { porcentaje: true },
      }),
      this.prisma.solicitud.count(),
      this.prisma.solicitud.aggregate({
        where: { estado: 'PAGADO' },
        _sum: { montoUf: true },
      }),
    ]);

    // Distribución por nivel 1..5 (rellena con 0 los niveles sin diagnósticos).
    const nivelCount = new Map<number, number>();
    for (const fila of porNivelRaw) {
      if (fila.nivelGlobal != null)
        nivelCount.set(fila.nivelGlobal, fila._count._all);
    }
    const porNivel = [1, 2, 3, 4, 5].map((nivel) => ({
      nivel,
      n: nivelCount.get(nivel) ?? 0,
    }));

    const porDimension = porDimensionRaw
      .map((d) => ({
        dimension: d.dimension,
        promedio:
          d._avg.porcentaje != null ? Math.round(Number(d._avg.porcentaje)) : 0,
      }))
      .sort((a, b) => a.promedio - b.promedio);

    return {
      cartera: {
        totalEmpresas,
        totalClientesSuite,
        porTamano: this.aConteos(porTamano, 'tamano'),
        porSector: this.aConteos(porSector, 'sector'),
        porRegion: this.aConteos(porRegion, 'region'),
      },
      madurez: {
        diagnosticosCompletados: completados,
        madurezGlobalPromedio:
          avgMadurez._avg.madurezGlobalPct != null
            ? Math.round(Number(avgMadurez._avg.madurezGlobalPct))
            : null,
        porNivel,
        porDimension,
      },
      conversion: {
        leads: totalEmpresas,
        diagnosticosIniciados: iniciados,
        diagnosticosCompletados: completados,
        tasaFinalizacion:
          iniciados > 0 ? Math.round((completados / iniciados) * 100) : null,
        solicitudes: totalSolicitudes,
        ingresosUf: ingresos._sum.montoUf != null ? Number(ingresos._sum.montoUf) : 0,
      },
    };
  }
}
