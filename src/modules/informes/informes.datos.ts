// Constantes y fórmulas deterministas del Informe Ejecutivo, extraídas tal cual
// del Motor real (diagnostico.html): niveles de madurez, umbrales de semáforo
// y las estimaciones de costo. NO son de IA — el sistema las calcula.
// El valor UTM ya no vive acá: se consulta en vivo vía ConfiguracionService
// (mindicador.cl), ver módulo `configuracion`.

// Sueldo promedio de referencia para estimar el costo de rotación.
export const SUELDO_PROM_CLP = 700000;

export interface NivelMadurez {
  num: number;
  label: string;
  desc: string;
}

// HRBP_LEVELS del Motor: 5 niveles por tramo de % de madurez global.
const NIVELES: {
  num: number;
  label: string;
  range: [number, number];
  desc: string;
}[] = [
  {
    num: 1,
    label: 'Inicial',
    range: [0, 20],
    desc: 'La gestión es reactiva e informal. Predomina la improvisación: no hay procesos ni definiciones estratégicas documentadas.',
  },
  {
    num: 2,
    label: 'Básico',
    range: [21, 40],
    desc: 'Existen algunas prácticas, pero aisladas y poco sistemáticas. Se reconoce la necesidad de ordenar, sin un modelo claro.',
  },
  {
    num: 3,
    label: 'Intermedio',
    range: [41, 60],
    desc: 'Hay procesos definidos y aplicados en las áreas clave. La gestión es ordenada, aunque todavía no está plenamente integrada.',
  },
  {
    num: 4,
    label: 'Avanzado',
    range: [61, 80],
    desc: 'La gestión es sistemática, medida y alineada al negocio. Se toman decisiones basadas en datos y se gestiona el talento.',
  },
  {
    num: 5,
    label: 'Estratégico',
    range: [81, 100],
    desc: 'La organización opera como un sistema maduro: la gestión de personas es socia del negocio y motor de su estrategia.',
  },
];

export function nivelDe(pct: number): NivelMadurez {
  const nivel =
    NIVELES.find((n) => pct >= n.range[0] && pct <= n.range[1]) ?? NIVELES[0];
  return { num: nivel.num, label: nivel.label, desc: nivel.desc };
}

// Umbral de semáforo del Motor (buildExecReport): >=60 Fortaleza, >=40 A
// mejorar, <40 Prioritario.
export type EstadoDimension = 'Fortaleza' | 'A mejorar' | 'Prioritario';
export function estadoDe(pct: number): EstadoDimension {
  if (pct >= 60) return 'Fortaleza';
  if (pct >= 40) return 'A mejorar';
  return 'Prioritario';
}

// Costo anual estimado de la rotación no gestionada (Motor: nTrab * 0.20 *
// sueldo anual * 0.50). Referencial.
export function costoRotacionClp(nTrabajadores: number): number {
  return Math.round(nTrabajadores * 0.2 * (SUELDO_PROM_CLP * 12) * 0.5);
}

// Dotación de RR.HH. recomendada según el estándar (Motor: ~2% de la dotación,
// mínimo 1 persona dedicada).
export function estructuraRecomendada(nTrabajadores: number): number {
  return Math.max(1, Math.round(nTrabajadores * 0.02));
}

// Formatea un monto en CLP redondeado al millar, como en el Motor (fmtCLP).
export function formatearClp(n: number): string {
  const redondeado = Math.round(n / 1000) * 1000;
  return '$' + redondeado.toLocaleString('es-CL');
}

// Formatea un monto abreviado a millones, como en el entregable real ($25,1M).
export function formatearClpMillones(n: number): string {
  const millones = n / 1_000_000;
  return '$' + millones.toFixed(1).replace('.', ',') + 'M';
}

// Datos deterministas que consume renderPdf (calculados por el service desde la
// BD, no por la IA).
export interface DatosDeterministas {
  madurezGlobalPct: number;
  nivel: NivelMadurez;
  semaforo: {
    dimension: string;
    porcentaje: number;
    estado: EstadoDimension;
  }[];
  multaMaxClp: number;
  nLegalesAbiertas: number;
  rotacionClp: number;
  nTrabajadores: number;
  estructuraRecomendada: number;
  nCriterios: number;
  tieneBrechasSST: boolean;
}
