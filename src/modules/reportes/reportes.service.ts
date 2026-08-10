import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { PreguntasService } from '../preguntas/preguntas.service';
import { ConfiguracionService } from '../configuracion/configuracion.service';
import { costoRotacionClp } from '../informes/informes.datos';
import { limpiarTextoPregunta } from '../../common/texto-pregunta';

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
// familias del doc "Reportes_Internos_Indicadores_Administrador": A (Cartera),
// B (Madurez), C (Brechas frecuentes), D (Benchmarking: percentiles por
// dimensión), E (Cumplimiento legal), F (Conversión + MRR/ARR) y G (Uso:
// tiempo promedio del diagnóstico, abandono por dimensión y aperturas por
// módulo de la Suite vía EventoUso).

// Etiquetas legibles de los módulos de la Suite (para el reporte de uso G).
const MODULO_LABEL: Record<string, string> = {
  portada: 'Portada',
  dimension: 'Dimensiones',
  marco: 'Marco Estratégico',
  'mi-diagnostico': 'Mi Diagnóstico',
  'mis-informes': 'Mis Informes',
};

@Injectable()
export class ReportesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly preguntasService: PreguntasService,
    private readonly configuracionService: ConfiguracionService,
  ) {}

  private aConteos(
    filas: Array<{ _count: { _all: number } }>,
    campo: string,
    etiquetas?: Record<string, string>,
  ): Conteo[] {
    return filas
      .map((f) => {
        // Los campos de groupBy (tamano, sector, rubro, region, tipoServicio)
        // son strings.
        const clave =
          (f as unknown as Record<string, string | null>)[campo] ?? 'Sin dato';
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

    // ── Familias C (brechas), D (benchmarking), E (cumplimiento), MRR y G ──
    const [
      brechas,
      dimValores,
      mrrAgg,
      tiempos,
      empresasNTrab,
      iniciadosConResp,
      eventosUso,
    ] = await Promise.all([
      this.prisma.respuestaDiagnostico.findMany({
        where: { esBrecha: true, diagnostico: { estado: 'COMPLETADO' } },
        select: {
          preguntaId: true,
          valorCumplimiento: true,
          pregunta: {
            select: {
              texto: true,
              dimension: true,
              subarea: true,
              multaUtmMax: true,
            },
          },
          diagnostico: {
            select: {
              empresaId: true,
              empresa: { select: { sector: true, tamano: true } },
            },
          },
        },
      }),
      this.prisma.dimensionResultado.findMany({
        where: { diagnostico: { estado: 'COMPLETADO' } },
        select: { dimension: true, porcentaje: true },
      }),
      this.prisma.solicitud.aggregate({
        where: {
          tipoServicio: 'ACOMPANAMIENTO',
          estado: { in: ['CONFIRMADO', 'PAGADO'] },
        },
        _sum: { montoUf: true },
      }),
      this.prisma.diagnostico.findMany({
        where: { estado: 'COMPLETADO', completadoEn: { not: null } },
        select: { createdAt: true, completadoEn: true },
      }),
      this.prisma.empresa.findMany({
        where: { diagnosticos: { some: { estado: 'COMPLETADO' } } },
        select: { nTrabajadores: true },
      }),
      // G. Abandono: diagnósticos empezados y no terminados, con las respuestas
      // que alcanzaron a dar (para ver en qué módulo se quedaron).
      this.prisma.diagnostico.findMany({
        where: { estado: 'INICIADO' },
        select: { respuestas: { select: { preguntaId: true } } },
      }),
      // G. Uso: eventos de apertura de módulos de la Suite.
      this.prisma.eventoUso.groupBy({
        by: ['modulo'],
        _count: { _all: true },
      }),
    ]);

    // C. Brechas más frecuentes (transversales, por dimensión, sector, tamaño).
    const contar = (
      clave: (b: (typeof brechas)[number]) => string,
    ): Conteo[] => {
      const m = new Map<string, number>();
      for (const b of brechas) {
        const k = clave(b);
        m.set(k, (m.get(k) ?? 0) + 1);
      }
      return [...m]
        .map(([label, n]) => ({ label, n }))
        .sort((a, b) => b.n - a.n);
    };
    const topBrechas = contar((b) =>
      limpiarTextoPregunta(b.pregunta.texto),
    ).slice(0, 10);
    const brechasPorDimension = contar((b) => b.pregunta.dimension);
    const brechasPorSector = contar((b) => b.diagnostico.empresa.sector);
    const brechasPorTamano = contar((b) => b.diagnostico.empresa.tamano);

    // Costo del desorden legal (E): suma de las multas máx. de las brechas
    // legales con tope, × UTM. Cuentan NO_CUMPLE y PARCIAL (la obligación
    // existe y está a medias, expone igual); NA no, porque no le aplica.
    const conMultaLegal = brechas.filter(
      (b) =>
        b.valorCumplimiento === 'NO_CUMPLE' ||
        b.valorCumplimiento === 'PARCIAL',
    );
    // Para los gates solo sirve NO_CUMPLE: un OCULTAR_SI se dispara con
    // "no_cumple", no con "parcial", así que con PARCIAL la dependiente sigue
    // visible y se responde aparte (no hay multa implícita que sumar).
    const controlesNoCumple = brechas.filter(
      (b) => b.valorCumplimiento === 'NO_CUMPLE',
    );
    const multaBrechasDirectas = conMultaLegal.reduce(
      (s, b) => s + (b.pregunta.multaUtmMax ?? 0),
      0,
    );
    // Preguntas ocultas por un gate OCULTAR_SI cuyo control quedó en No
    // cumple (ver informes.service.ts): sin RespuestaDiagnostico propia,
    // pero cuentan una vez por cada diagnóstico donde su control fue brecha.
    const idsControl = [...new Set(controlesNoCumple.map((b) => b.preguntaId))];
    const dependientesOcultas = idsControl.length
      ? await this.prisma.pregunta.findMany({
          where: {
            preguntaCondicionId: { in: idsControl },
            gateTipo: 'OCULTAR_SI',
            gateValores: { has: 'no_cumple' },
          },
          select: { preguntaCondicionId: true, multaUtmMax: true },
        })
      : [];
    const multaDependientesOcultas = dependientesOcultas.reduce((s, dep) => {
      const vecesControlNoCumple = controlesNoCumple.filter(
        (b) => b.preguntaId === dep.preguntaCondicionId,
      ).length;
      return s + vecesControlNoCumple * (dep.multaUtmMax ?? 0);
    }, 0);
    const multaUtmTotal = multaBrechasDirectas + multaDependientesOcultas;
    const utmClp = await this.configuracionService.obtenerUtmClp();
    const costoLegalClp = multaUtmTotal * utmClp;
    // Costo del desorden agregado (C): legal + rotación estimada de la cartera.
    const rotacionClp = empresasNTrab.reduce(
      (s, e) => s + costoRotacionClp(e.nTrabajadores),
      0,
    );
    const costoDesordenClp = costoLegalClp + rotacionClp;

    // E. Cumplimiento legal.
    const empresasConBrechaLegal = new Set(
      conMultaLegal.map((b) => b.diagnostico.empresaId),
    );
    const pctConBrechasLegales =
      empresasConCompletado > 0
        ? Math.round(
            (empresasConBrechaLegal.size / empresasConCompletado) * 100,
          )
        : null;
    const temasLegales: Conteo[] = (() => {
      const m = new Map<string, number>();
      for (const b of conMultaLegal) {
        if (b.pregunta.subarea) {
          m.set(b.pregunta.subarea, (m.get(b.pregunta.subarea) ?? 0) + 1);
        }
      }
      return [...m]
        .map(([label, n]) => ({ label, n }))
        .sort((a, b) => b.n - a.n)
        .slice(0, 8);
    })();

    // D. Benchmarking: percentiles (p25/p50/p75) por dimensión.
    const valoresPorDim = new Map<string, number[]>();
    for (const d of dimValores) {
      const arr = valoresPorDim.get(d.dimension) ?? [];
      arr.push(Number(d.porcentaje));
      valoresPorDim.set(d.dimension, arr);
    }
    const percentil = (arr: number[], p: number): number => {
      if (arr.length === 0) return 0;
      const s = [...arr].sort((a, b) => a - b);
      const i = Math.min(s.length - 1, Math.floor((p / 100) * s.length));
      return Math.round(s[i]);
    };
    const percentilesPorDimension = [...valoresPorDim]
      .map(([dimension, arr]) => ({
        dimension,
        p25: percentil(arr, 25),
        p50: percentil(arr, 50),
        p75: percentil(arr, 75),
      }))
      .sort((a, b) => a.dimension.localeCompare(b.dimension));

    // MRR (Acompañamiento activo) y su proyección anual.
    const mrrUf = mrrAgg._sum.montoUf != null ? Number(mrrAgg._sum.montoUf) : 0;

    // G. Tiempo promedio en completar el diagnóstico (minutos): desde createdAt
    // (inicio) hasta completadoEn (fin). El query solo trae diagnósticos
    // TERMINADOS (estado COMPLETADO y con completadoEn), así que el promedio
    // nunca incluye encuestas a medio llenar. El front lo muestra en min/h/días.
    const tiempoPromedioMin =
      tiempos.length > 0
        ? Math.round(
            tiempos.reduce(
              (s, t) =>
                s + (t.completadoEn!.getTime() - t.createdAt.getTime()) / 60000,
              0,
            ) / tiempos.length,
          )
        : null;

    // G. Abandono por dimensión: para cada diagnóstico iniciado y no terminado,
    // buscamos la dimensión de la última pregunta que alcanzó a responder. Así
    // vemos en qué punto de la encuesta se está quedando la gente.
    const preguntas = await this.preguntasService.findAll();
    const infoPorPregunta = new Map(
      preguntas.map((p) => [
        p.id,
        { dimension: p.dimension, orden: p.orden ?? 0 },
      ]),
    );
    const abandonoPorDimension = new Map<string, number>();
    let sinResponder = 0;
    for (const diag of iniciadosConResp) {
      if (diag.respuestas.length === 0) {
        sinResponder += 1;
        continue;
      }
      // La pregunta respondida más avanzada (mayor orden) marca dónde se detuvo.
      let dim = 'Sin dato';
      let maxOrden = -1;
      for (const r of diag.respuestas) {
        const info = infoPorPregunta.get(r.preguntaId);
        if (info && info.orden > maxOrden) {
          maxOrden = info.orden;
          dim = info.dimension;
        }
      }
      abandonoPorDimension.set(dim, (abandonoPorDimension.get(dim) ?? 0) + 1);
    }
    const abandono = {
      sinResponder,
      porDimension: [...abandonoPorDimension.entries()]
        .map(([dimension, cantidad]) => ({ dimension, cantidad }))
        .sort((a, b) => b.cantidad - a.cantidad),
    };

    // G. Uso por módulo de la Suite (aperturas registradas por EventoUso).
    const usoPorModulo = eventosUso
      .map((e) => ({
        modulo: e.modulo,
        etiqueta: MODULO_LABEL[e.modulo] ?? e.modulo,
        aperturas: e._count._all,
      }))
      .sort((a, b) => b.aperturas - a.aperturas);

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
        // Conteos a nivel EMPRESA para el embudo comercial (anidados: todos son
        // subconjuntos de la cartera). "solicitudes" es a nivel registro y no
        // sirve para el embudo (una empresa puede tener varias).
        empresasConCompletado,
        empresasConServicio,
        ingresosUf:
          ingresos._sum.montoUf != null ? Number(ingresos._sum.montoUf) : 0,
        // MRR = Acompañamiento activo (recurrente); ARR = proyección a 12 meses.
        mrrUf,
        arrUf: mrrUf * 12,
      },
      brechas: {
        top: topBrechas,
        porDimension: brechasPorDimension,
        porSector: brechasPorSector,
        porTamano: brechasPorTamano,
        costoDesordenClp,
      },
      benchmarking: {
        madurezPorSector,
        madurezPorTamano,
        percentilesPorDimension,
      },
      cumplimiento: {
        pctConBrechasLegales,
        temasLegales,
        costoLegalClp,
      },
      uso: {
        tiempoPromedioMin,
        abandono,
        porModulo: usoPorModulo,
      },
    };
  }
}
