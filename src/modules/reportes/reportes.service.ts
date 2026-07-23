import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

export interface Conteo {
  label: string;
  n: number;
}

export interface Promedio {
  label: string;
  promedio: number;
}

const SERVICIO_LABEL: Record<string, string> = {
  PLAN_ACCION: 'Plan de Acción',
  ACOMPANAMIENTO: 'Acompañamiento',
};

// Panel interno de PPT HR (SEG-04 / Ley 21.719): SOLO datos agregados y
// anonimizados — nunca se devuelve una empresa identificable. Cubre las
// familias A (Cartera), B (Madurez) y F (Conversión) del doc
// "Reportes_Internos_Indicadores_Administrador". Brechas (C), benchmarking (D),
// cumplimiento agregado (E) y uso del producto (G) quedan para cuando haya
// volumen / instrumentación de eventos. MRR y retención quedan pendientes hasta
// modelar facturación recurrente.
@Injectable()
export class ReportesService {
  constructor(private readonly prisma: PrismaService) {}

  private aConteos(
    filas: Array<{ _count: { _all: number } }>,
    campo: string,
    etiquetas?: Record<string, string>,
  ): Conteo[] {
    return filas
      .map((f) => {
        const clave = String((f as Record<string, unknown>)[campo] ?? '—');
        return { label: etiquetas?.[clave] ?? clave, n: f._count._all };
      })
      .sort((a, b) => b.n - a.n);
  }

  // Promedio de un valor agrupado por una clave (para madurez por sector/tamaño
  // y evolución), calculado en memoria: Prisma no agrupa por campo de relación.
  private promedioPorGrupo<T>(
    items: T[],
    clave: (x: T) => string,
    valor: (x: T) => number,
  ): Map<string, number> {
    const acc = new Map<string, { suma: number; n: number }>();
    for (const it of items) {
      const k = clave(it);
      const prev = acc.get(k) ?? { suma: 0, n: 0 };
      prev.suma += valor(it);
      prev.n += 1;
      acc.set(k, prev);
    }
    const out = new Map<string, number>();
    for (const [k, { suma, n }] of acc)
      out.set(k, Math.round(suma / Math.max(1, n)));
    return out;
  }

  // Cache del resumen: la agregación son ~17 queries a Aiven y el panel no
  // necesita datos al segundo. Se sirve de memoria por 60s.
  private cacheResumen: {
    data: Awaited<ReturnType<ReportesService['calcularResumen']>>;
    expira: number;
  } | null = null;
  private readonly TTL_RESUMEN_MS = 60_000;

  async resumen() {
    if (this.cacheResumen && Date.now() < this.cacheResumen.expira) {
      return this.cacheResumen.data;
    }
    const data = await this.calcularResumen();
    this.cacheResumen = { data, expira: Date.now() + this.TTL_RESUMEN_MS };
    return data;
  }

  async calcularResumen() {
    const [
      totalEmpresas,
      totalClientesSuite,
      porTamano,
      porSector,
      porRubro,
      porRegion,
      serviciosContratados,
      completados,
      iniciados,
      avgMadurez,
      porNivelRaw,
      porDimensionRaw,
      totalSolicitudes,
      ingresos,
      empresasConServicio,
      empresasConCompletado,
      completadosDetalle,
    ] = await Promise.all([
      this.prisma.empresa.count(),
      this.prisma.clienteSuite.count(),
      this.prisma.empresa.groupBy({ by: ['tamano'], _count: { _all: true } }),
      this.prisma.empresa.groupBy({ by: ['sector'], _count: { _all: true } }),
      this.prisma.empresa.groupBy({ by: ['rubro'], _count: { _all: true } }),
      this.prisma.empresa.groupBy({ by: ['region'], _count: { _all: true } }),
      this.prisma.solicitud.groupBy({
        by: ['tipoServicio'],
        _count: { _all: true },
      }),
      this.prisma.diagnostico.count({ where: { estado: 'COMPLETADO' } }),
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
      this.prisma.empresa.count({ where: { solicitudes: { some: {} } } }),
      this.prisma.empresa.count({
        where: { diagnosticos: { some: { estado: 'COMPLETADO' } } },
      }),
      this.prisma.diagnostico.findMany({
        where: { estado: 'COMPLETADO', madurezGlobalPct: { not: null } },
        select: {
          madurezGlobalPct: true,
          fecha: true,
          empresa: { select: { sector: true, tamano: true } },
        },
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

    // Madurez por industria (sector) y por tamaño, desde los completados.
    const val = (d: (typeof completadosDetalle)[number]) =>
      Number(d.madurezGlobalPct);
    const sectorMap = this.promedioPorGrupo(
      completadosDetalle,
      (d) => d.empresa.sector,
      val,
    );
    const tamanoMap = this.promedioPorGrupo(
      completadosDetalle,
      (d) => d.empresa.tamano,
      val,
    );
    const madurezPorSector: Promedio[] = [...sectorMap]
      .map(([label, promedio]) => ({ label, promedio }))
      .sort((a, b) => b.promedio - a.promedio);
    const madurezPorTamano: Promedio[] = [...tamanoMap]
      .map(([label, promedio]) => ({ label, promedio }))
      .sort((a, b) => b.promedio - a.promedio);

    // Evolución de la madurez por mes (una empresa puede rediagnosticarse).
    const mesMap = this.promedioPorGrupo(
      completadosDetalle,
      (d) => d.fecha.toISOString().slice(0, 7), // YYYY-MM
      val,
    );
    const evolucion = [...mesMap]
      .map(([mes, promedio]) => ({ mes, promedio }))
      .sort((a, b) => a.mes.localeCompare(b.mes));

    return {
      cartera: {
        totalEmpresas,
        totalClientesSuite,
        porTamano: this.aConteos(porTamano, 'tamano'),
        porSector: this.aConteos(porSector, 'sector'),
        porRubro: this.aConteos(porRubro, 'rubro'),
        porRegion: this.aConteos(porRegion, 'region'),
        serviciosContratados: this.aConteos(
          serviciosContratados,
          'tipoServicio',
          SERVICIO_LABEL,
        ),
      },
      madurez: {
        diagnosticosCompletados: completados,
        madurezGlobalPromedio:
          avgMadurez._avg.madurezGlobalPct != null
            ? Math.round(Number(avgMadurez._avg.madurezGlobalPct))
            : null,
        porNivel,
        porDimension,
        porSector: madurezPorSector,
        porTamano: madurezPorTamano,
        evolucion,
      },
      conversion: {
        leads: totalEmpresas,
        diagnosticosIniciados: iniciados,
        diagnosticosCompletados: completados,
        tasaFinalizacion:
          iniciados > 0 ? Math.round((completados / iniciados) * 100) : null,
        // % de empresas que, habiendo completado el diagnóstico, pasaron a un
        // servicio (tienen al menos una solicitud).
        conversionServicioPct:
          empresasConCompletado > 0
            ? Math.round((empresasConServicio / empresasConCompletado) * 100)
            : null,
        solicitudes: totalSolicitudes,
        ingresosUf:
          ingresos._sum.montoUf != null ? Number(ingresos._sum.montoUf) : 0,
      },
    };
  }
}
