// Arma los 3 entregables reales a partir del contenidoJson que devuelve
// Claude (ver la forma exacta de cada JSON en claude.prompts.ts) más los
// datos de la empresa. Estructura basada en los entregables reales de
// referencia (Informes entregables diagnostico/*.docx|pptx|xlsx).
import { existsSync } from 'fs';
import { join } from 'path';
import PDFDocument from 'pdfkit';
import PptxGenJS from 'pptxgenjs';
import ExcelJS from 'exceljs';
import {
  formatearClpMillones,
  type DatosDeterministas,
} from './informes.datos';

// Imágenes fijas del informe (foto del fundador, línea de tiempo de trayectoria).
// En prod viven en dist (nest-cli las copia); en dev se resuelven desde src.
function assetPath(nombre: string): string {
  const enDist = join(__dirname, 'assets', nombre);
  if (existsSync(enDist)) return enDist;
  return join(process.cwd(), 'src', 'modules', 'informes', 'assets', nombre);
}

const NAVY = '#13243F';
const MINT = '#00C896';
const GREEN = '#0B7A5E';
const RED = '#B0322B';
const AMBER = '#9C6A12';
const GRAY = '#5B6B85';
const LINE = '#D9DEE6';
const ICE = '#F2F5F9';
const MINTBG = '#D6F3E6';
const AMBERBG = '#FBEFD6';
const REDBG = '#F8DAD7';

export type PrioridadFicha = 'CRITICO' | 'IMPORTANTE' | 'MEJORA';

export interface EjecutivoContenido {
  laEmpresa: string;
  mercado: string;
  queSignifica: string;
  planAccion: {
    titulo: string;
    prioridad: PrioridadFicha;
    plazo: string;
    problema: string;
    porQueImporta: string;
    solucion: string;
    comoHacerlo: string;
  }[];
  fortalezas: string[];
  resumenFortalezas: string;
  conclusion: string;
  pasosASeguir: { cuando: string; accion: string }[];
}

export interface HojaRutaContenido {
  portada: { empresa: string; nivelMadurezGlobal: string; fecha: string };
  puntoDePartida: { dimension: string; nivel: number }[];
  etapa1MesUno: { accion: string; dimension: string; responsable: string }[];
  etapa2Meses2a6: { accion: string; dimension: string; responsable: string }[];
  etapa3SeisMesesADosAnios: {
    accion: string;
    dimension: string;
    responsable: string;
  }[];
  cierre: string;
}

export type FaseGantt = 'CUMPLIMIENTO' | 'FUNDAMENTOS' | 'RECOMENDABLES';

export interface GanttContenido {
  tareas: {
    fase: FaseGantt;
    tarea: string;
    pasos: string[];
    dimension: string;
    prioridad: string;
    responsable: string;
    inicioMes: number;
    duracionSemanas: number;
  }[];
}

export interface EmpresaContexto {
  razonSocial: string;
  tamano: string;
  sector: string;
  rubro: string;
}

function formatearFecha(fecha: Date): string {
  return fecha.toLocaleDateString('es-CL', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

// ==================== INFORME EJECUTIVO (PDF) ====================

// Texto fijo (boilerplate) del informe — no depende del diagnóstico ni de la
// IA, sale igual en todos los informes (tomado del entregable real).
// [número, título, subtítulo, descripción, esInforme(paso 1-3) vs plan(4-6)]
const METODO_6R: [string, string, string, string, boolean][] = [
  [
    '1',
    'Revelar',
    'diagnóstico de madurez (8 áreas)',
    '¿Cómo está hoy la gestión de personas de la empresa?',
    true,
  ],
  [
    '2',
    'Reconocer',
    'hallazgos y brechas (semáforo)',
    'Clasificamos cada punto: fortaleza, oportunidad o brecha crítica.',
    true,
  ],
  [
    '3',
    'Riesgo',
    'impacto de no actuar (en CLP)',
    '¿Qué le puede costar caro y cuánto en plata? (legal, laboral, económico).',
    true,
  ],
  [
    '4',
    'Recomendar',
    'plan de acción SMART',
    'Cada brecha se vuelve una acción: qué, quién, cuándo e indicador.',
    false,
  ],
  [
    '5',
    'Resolver',
    'implementación guiada',
    'La empresa ejecuta el plan paso a paso con apoyo de la Suite HR.',
    false,
  ],
  [
    '6',
    'Reportar',
    'resultados y cuadro de mando',
    'Medimos el avance: antes vs. después, cumplimiento del plan y próximos pasos.',
    false,
  ],
];

const HORIZONTES: [string, string, string][] = [
  [
    'Mes 1',
    'Cumplimiento legal',
    'Cierra el riesgo de multa: se ordena lo exigible de inmediato.',
  ],
  [
    'Mes 2–3',
    'Fundamentos',
    'Ordena contratos, estructura y selección con criterio técnico.',
  ],
  [
    'Mes 4–6',
    'Consolidación',
    'Formaliza procesos y políticas; cierra brechas recomendables a su tamaño.',
  ],
  [
    '6–12 meses',
    'Optimización',
    'Mide con KPIs, instala el reporte a Gerencia y mejora con datos.',
  ],
  [
    '1–2 años',
    'Madurez estratégica',
    'RR.HH. como socio del negocio, alineado al plan estratégico.',
  ],
];

const QUIENES_SOMOS =
  'PPT HR Solutions ayuda a las pequeñas y medianas empresas chilenas a ordenar su gestión de personas: medimos su madurez en RR.HH., cuantificamos en pesos el riesgo de no cumplir y entregamos un plan concreto para cerrarlo. Combinamos experiencia de terreno en grandes operaciones con un método propio —el PPT HR 6R— y herramientas digitales.';

// Cierre de la sección (va después de la Formación, como en el entregable real).
const QUIENES_SOMOS_CIERRE =
  'Combinamos experiencia práctica en grandes operaciones con una metodología propia, el modelo PPT HR 6R, y herramientas digitales orientadas a la toma de decisiones. Unimos método y herramienta, dejando capacidades instaladas en tu empresa para que gestiones a tu gente con autonomía.';

// Bio del fundador (texto fijo, igual en todos los informes — tomado del entregable real).
const BIO_PATRICIO =
  'Patricio Pinto Troncoso, fundador. Más de 20 años en Gestión de Personas, como Business Partner y líder de Gestión de Personas, HRBP, Jefe, Subgerente y Gerente, en industrias de alta dotación: consumo masivo, agroindustria, retail, servicios y logística. Perfil orientado a procesos, datos e indicadores, con experiencia liderando transformaciones organizacionales, negociación colectiva y modelos de People Analytics. Actualmente cursa el Magíster en Dirección de Personas de la Universidad de los Andes.';

const FORMACION_PATRICIO: string[] = [
  'Magíster en Dirección de Personas — Universidad de los Andes (en curso).',
  'Diplomado en Gestión para Profesionales — Universidad de Chile.',
  'Ingeniero en Administración de Empresas, mención Recursos Humanos — INACAP.',
];

// Contexto de mercado (referencial): boilerplate fijo, no depende del diagnóstico
// ni de la IA (tomado del entregable real). Se muestra en la sección Hoja de ruta.
const CONTEXTO_MERCADO: string[] = [
  'EY Work Reimagined 2025: 88% de las organizaciones ya usa IA, pero solo 28% logra un impacto transformador. Lo que separa a unas de otras es el orden interno —procesos y datos confiables— antes de la tecnología.',
  'Deloitte: la analítica de personas y la gobernanza de datos (Ley 21.719) ya son estándar. Empezar por unos pocos KPIs simples, como propone este plan, es el primer paso realista.',
];

const NOTA_LEGAL =
  'Nota legal y metodológica. Las cifras de exposición y rotación son estimaciones de orden de magnitud con supuestos conservadores (rotación 20%, costo de reemplazo 50% del sueldo anual, referencia SHRM), no datos contables. Los puntos de cumplimiento deben validarse con un abogado laboral antes de ejecutarlos. Diagnóstico basado en los criterios respondidos a la fecha del informe.';

const CONTACTO_PPTHR =
  'Patricio Pinto Troncoso · patricio.pinto@ppthr.cl · +56 9 6333 8816 · ppthr.cl';

// Índice (página "Contenido"): las 9 secciones, igual que el entregable real.
const SECCIONES_TOC: [string, string][] = [
  [
    'Introducción: la empresa y su mercado',
    'Quién es la empresa, en qué sector se mueve y cómo está ese mercado hoy.',
  ],
  [
    'Cómo trabajamos: nuestro método',
    'El método PPT HR 6R con que levantamos y damos seguimiento al diagnóstico.',
  ],
  [
    'El diagnóstico en una página',
    'Nivel de madurez, semáforo de las 8 áreas, lo que está en juego y las prioridades de la semana.',
  ],
  [
    'Lo que está haciendo bien',
    'Las fortalezas sobre las que se construye el resto.',
  ],
  [
    'Plan de acción: el problema y su solución',
    'Cada brecha con su problema, por qué importa, qué hacer y cómo, paso a paso.',
  ],
  [
    'La estructura de RR.HH. que necesita',
    'Cuánta gente de personas conviene para una empresa de su tamaño.',
  ],
  [
    'Hoja de ruta',
    'El orden en el tiempo: qué resolver primero y qué después.',
  ],
  [
    'Conclusión y próximos pasos',
    'El cierre del caso y los pasos concretos a seguir.',
  ],
  ['Quiénes somos', 'La experiencia y el respaldo detrás de PPT HR Solutions.'],
];

const COLOR_PRIORIDAD_FICHA: Record<PrioridadFicha, string> = {
  CRITICO: RED,
  IMPORTANTE: AMBER,
  MEJORA: AMBER,
};
const GRUPO_PRIORIDAD: Record<PrioridadFicha, string> = {
  CRITICO: 'CRÍTICO — Cerrar este mes (riesgo de multa)',
  IMPORTANTE: 'IMPORTANTE — Próximos 3 meses (fundamentos)',
  MEJORA: 'MEJORA — 6 a 12 meses (medir y consolidar)',
};

export async function renderPdf(
  contenido: EjecutivoContenido,
  empresa: EmpresaContexto,
  datos: DatosDeterministas,
  fechaGeneracion: Date,
): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 56, bufferPages: true });
  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));
  const fin = new Promise<Buffer>((resolve) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
  });

  const izq = doc.page.margins.left;
  const anchoUtil = doc.page.width - izq - doc.page.margins.right;
  const limiteInferior = () => doc.page.height - doc.page.margins.bottom;

  // Estrella de 5 puntas (la fuente estándar no trae el glifo ★, se dibuja).
  function estrella(cx: number, cy: number, r: number, color: string) {
    const pts: [number, number][] = [];
    for (let k = 0; k < 10; k++) {
      const radio = k % 2 === 0 ? r : r * 0.42;
      const ang = (Math.PI / 5) * k - Math.PI / 2;
      pts.push([cx + radio * Math.cos(ang), cy + radio * Math.sin(ang)]);
    }
    doc.moveTo(pts[0][0], pts[0][1]);
    for (let k = 1; k < pts.length; k++) doc.lineTo(pts[k][0], pts[k][1]);
    doc.closePath().fill(color);
  }

  // Flecha ↓ conectora (la fuente estándar no trae el glifo, se dibuja).
  function flechaAbajo() {
    const cx = izq + anchoUtil / 2;
    const y = doc.y + 2;
    doc
      .moveTo(cx, y)
      .lineTo(cx, y + 8)
      .strokeColor('#9FB0D0')
      .lineWidth(1)
      .stroke();
    doc
      .moveTo(cx - 3, y + 5)
      .lineTo(cx, y + 9)
      .lineTo(cx + 3, y + 5)
      .strokeColor('#9FB0D0')
      .stroke();
    doc.y = y + 14;
    doc.x = izq;
  }

  function seccion(numero: number, titulo: string) {
    doc.addPage();
    doc
      .fillColor(MINT)
      .font('Helvetica-Bold')
      .fontSize(16)
      .text(String(numero), izq, doc.page.margins.top, { continued: true });
    doc.fillColor(NAVY).text(`  ·  ${titulo}`);
    doc
      .moveTo(izq, doc.y + 4)
      .lineTo(doc.page.width - doc.page.margins.right, doc.y + 4)
      .strokeColor(LINE)
      .stroke();
    doc.moveDown(1.2);
  }

  function parrafo(texto: string, opts: { size?: number } = {}) {
    doc
      .fillColor('#262B33')
      .font('Helvetica')
      .fontSize(opts.size ?? 11)
      .text(texto, izq, doc.y, { width: anchoUtil, align: 'justify' });
    doc.moveDown(0.7);
  }

  function saltoSiHaceFalta(alto: number) {
    if (doc.y + alto > limiteInferior()) doc.addPage();
  }

  // ---------------- Portada ----------------
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(34).text('PPT');
  doc.rect(izq, doc.y, 90, 4).fill(MINT);
  doc.moveDown(0.3);
  doc.fillColor(NAVY).fontSize(11).font('Helvetica-Bold').text('HR SOLUTIONS');
  doc.moveDown(3);
  doc.moveDown(6);
  doc
    .fillColor(NAVY)
    .font('Helvetica-Bold')
    .fontSize(30)
    .text('INFORME EJECUTIVO', { align: 'center' });
  doc
    .fillColor(GRAY)
    .font('Helvetica')
    .fontSize(13)
    .text('Diagnóstico de Madurez en Gestión de Personas', { align: 'center' });
  // Barra teal centrada bajo el título.
  doc.rect(izq + anchoUtil / 2 - 45, doc.y + 8, 90, 6).fill(MINT);
  doc.moveDown(6);
  doc
    .fillColor(GRAY)
    .fontSize(10)
    .font('Helvetica-Oblique')
    .text('Preparado exclusivamente para', { align: 'center' });
  doc
    .fillColor(NAVY)
    .font('Helvetica-Bold')
    .fontSize(16)
    .text(empresa.razonSocial, { align: 'center' });
  doc
    .fillColor(GRAY)
    .font('Helvetica')
    .fontSize(10)
    .text(
      `${empresa.tamano} · ${empresa.sector} · ${formatearFecha(fechaGeneracion)}`,
      { align: 'center' },
    );
  doc.moveDown(0.8);
  doc.fillColor(NAVY).fontSize(10).text(CONTACTO_PPTHR, { align: 'center' });
  doc.moveDown(0.6);
  doc
    .fillColor(GRAY)
    .fontSize(9)
    .font('Helvetica-Oblique')
    .text('Documento confidencial · de uso reservado', { align: 'center' });

  // ---------------- Contenido (índice) ----------------
  doc.addPage();
  doc
    .fillColor(NAVY)
    .font('Helvetica-Bold')
    .fontSize(20)
    .text('Contenido', izq, doc.page.margins.top);
  doc
    .moveTo(izq, doc.y + 4)
    .lineTo(doc.page.width - doc.page.margins.right, doc.y + 4)
    .lineWidth(1.5)
    .strokeColor(MINT)
    .stroke();
  doc.moveDown(1.5);
  SECCIONES_TOC.forEach(([titulo, desc], i) => {
    const y0 = doc.y;
    doc
      .fillColor(MINT)
      .font('Helvetica-Bold')
      .fontSize(13)
      .text(String(i + 1), izq, y0 + 2, { width: 24 });
    doc
      .fillColor(NAVY)
      .font('Helvetica-Bold')
      .fontSize(11)
      .text(titulo, izq + 30, y0, { width: anchoUtil - 30 });
    doc
      .fillColor(GRAY)
      .font('Helvetica')
      .fontSize(9)
      .text(desc, izq + 30, doc.y, { width: anchoUtil - 30 });
    doc.moveDown(0.5);
    doc
      .moveTo(izq + 30, doc.y)
      .lineTo(doc.page.width - doc.page.margins.right, doc.y)
      .lineWidth(0.5)
      .strokeColor(LINE)
      .stroke();
    doc.moveDown(0.5);
    doc.x = izq;
  });

  // ---------------- 1. Introducción y mercado ----------------
  seccion(1, 'Introducción: la empresa y su mercado');
  const subtitulo = (texto: string) => {
    doc
      .fillColor(NAVY)
      .font('Helvetica-Bold')
      .fontSize(12)
      .text(texto, izq, doc.y);
    doc.moveDown(0.3);
  };
  subtitulo('La empresa');
  parrafo(contenido.laEmpresa);
  // Tabla de datos de la empresa (determinística, desde la BD).
  const filasInfo: [string, string][] = [
    ['Empresa', empresa.razonSocial],
    ['Tamaño', empresa.tamano],
    ['Dotación', `${datos.nTrabajadores} trabajadores`],
    ['Sector / Industria', empresa.sector],
    ['Rubro', empresa.rubro],
    ['Fecha del diagnóstico', formatearFecha(fechaGeneracion)],
    [
      'Alcance',
      `${datos.nCriterios} criterios evaluados en 8 dimensiones de gestión de personas`,
    ],
  ];
  const colEtiqueta = anchoUtil * 0.32;
  for (const [etiq, valor] of filasInfo) {
    saltoSiHaceFalta(22);
    const y0 = doc.y;
    const alto = 20;
    doc.rect(izq, y0, colEtiqueta, alto).fill(ICE);
    doc.rect(izq, y0, anchoUtil, alto).lineWidth(0.5).stroke(LINE);
    doc
      .moveTo(izq + colEtiqueta, y0)
      .lineTo(izq + colEtiqueta, y0 + alto)
      .stroke(LINE);
    doc
      .fillColor(NAVY)
      .font('Helvetica-Bold')
      .fontSize(9.5)
      .text(etiq, izq + 6, y0 + 5, { width: colEtiqueta - 10 });
    doc
      .fillColor('#262B33')
      .font('Helvetica')
      .fontSize(9.5)
      .text(valor, izq + colEtiqueta + 8, y0 + 5, {
        width: anchoUtil - colEtiqueta - 14,
      });
    doc.y = y0 + alto;
    doc.x = izq;
  }
  doc.moveDown(0.9);
  subtitulo('El mercado y su momento');
  parrafo(contenido.mercado);
  // Caja "Qué significa para la empresa" (mint, con las cifras).
  saltoSiHaceFalta(70);
  doc.moveDown(0.2);
  const yQue = doc.y;
  const altoQue =
    doc.heightOfString(contenido.queSignifica, {
      width: anchoUtil - 28,
      align: 'justify',
    }) + 30;
  doc.rect(izq, yQue, anchoUtil, altoQue).fill(MINTBG);
  doc.rect(izq, yQue, 4, altoQue).fill(MINT);
  doc
    .fillColor(NAVY)
    .font('Helvetica-Bold')
    .fontSize(10.5)
    .text(`Qué significa para ${empresa.razonSocial}.`, izq + 14, yQue + 10, {
      continued: true,
    });
  doc
    .fillColor('#262B33')
    .font('Helvetica')
    .text(` ${contenido.queSignifica}`, { width: anchoUtil - 28 });
  doc.y = yQue + altoQue;
  doc.x = izq;

  // ---------------- 2. Método 6R ----------------
  seccion(2, 'Cómo trabajamos: nuestro método');
  parrafo(
    'Antes de los resultados, en simple: es nuestro método propio —el PPT HR 6R, del diagnóstico a la acción medible—, seis etapas.',
    { size: 10.5 },
  );
  const etiquetaGrupo = (texto: string) => {
    doc
      .fillColor(MINT)
      .font('Helvetica-Bold')
      .fontSize(9)
      .text(texto, izq, doc.y, { width: anchoUtil });
    doc.moveDown(0.2);
  };
  METODO_6R.forEach(([n, tit, sub, desc, esInforme], idx) => {
    if (idx === 0) etiquetaGrupo('El informe gratis · esto que está leyendo');
    if (idx === 3)
      etiquetaGrupo('El plan y su seguimiento · continúa en la Carta Gantt');
    saltoSiHaceFalta(48);
    const y0 = doc.y;
    const alto = 42;
    // Caja con borde.
    doc.rect(izq, y0, anchoUtil, alto).lineWidth(1).stroke(MINT);
    // Cuadro de número (teal en pasos 1-3, navy en 4-6).
    doc.rect(izq, y0, 42, alto).fill(esInforme ? MINT : NAVY);
    doc
      .fillColor('#FFFFFF')
      .font('Helvetica-Bold')
      .fontSize(16)
      .text(n, izq, y0 + 13, { width: 42, align: 'center' });
    // Título + subtítulo teal en la misma línea.
    doc
      .fillColor(NAVY)
      .font('Helvetica-Bold')
      .fontSize(11)
      .text(tit, izq + 54, y0 + 8, { continued: true });
    doc.fillColor(GREEN).font('Helvetica').fontSize(9).text(`   ${sub}`);
    doc
      .fillColor('#5B6B85')
      .font('Helvetica')
      .fontSize(9.5)
      .text(desc, izq + 54, y0 + 23, { width: anchoUtil - 64 });
    doc.y = y0 + alto;
    doc.x = izq;
    if (idx < METODO_6R.length - 1) flechaAbajo();
    else doc.moveDown(0.5);
  });
  // Nuestra promesa (caja navy).
  saltoSiHaceFalta(56);
  const yProm = doc.y;
  doc.rect(izq, yProm, anchoUtil, 50).fill(NAVY);
  doc
    .fillColor(MINT)
    .font('Helvetica-Bold')
    .fontSize(11)
    .text('Nuestra promesa', izq, yProm + 8, {
      width: anchoUtil,
      align: 'center',
    });
  doc
    .fillColor('#FFFFFF')
    .font('Helvetica')
    .fontSize(9.5)
    .text(
      'No solo diagnosticamos brechas: las transformamos en riesgos visibles, acciones concretas, indicadores medibles y resultados gestionables.',
      izq + 20,
      yProm + 24,
      { width: anchoUtil - 40, align: 'center' },
    );
  doc.y = yProm + 50;
  doc.x = izq;

  // ---------------- 3. Diagnóstico en una página ----------------
  seccion(3, 'El diagnóstico en una página');
  // Banda de nivel: lidera con el nombre del nivel y el % en teal.
  const yNivel = doc.y;
  doc.rect(izq, yNivel, anchoUtil, 52).fill(NAVY);
  doc
    .fillColor('#FFFFFF')
    .font('Helvetica-Bold')
    .fontSize(17)
    .text(
      `Nivel ${datos.nivel.num} · ${datos.nivel.label}`,
      izq + 14,
      yNivel + 8,
      {
        continued: true,
      },
    );
  doc
    .fillColor(MINT)
    .fontSize(15)
    .text(`      ${datos.madurezGlobalPct.toFixed(2)}% de madurez global`);
  doc
    .fillColor('#CFD8EA')
    .font('Helvetica')
    .fontSize(8.5)
    .text(datos.nivel.desc, izq + 14, yNivel + 32, { width: anchoUtil - 28 });
  doc.y = yNivel + 52 + 12;
  doc.x = izq;

  // Semáforo (tabla de dimensiones)
  doc
    .fillColor(NAVY)
    .font('Helvetica-Bold')
    .fontSize(12)
    .text('Cómo está cada área (semáforo)', izq, doc.y);
  doc.moveDown(0.4);
  const colArea = anchoUtil * 0.6;
  const colPct = anchoUtil * 0.18;
  const colEst = anchoUtil * 0.22;
  const bgEstado = (e: string) =>
    e === 'Fortaleza' ? MINTBG : e === 'A mejorar' ? AMBERBG : REDBG;
  const fgEstado = (e: string) =>
    e === 'Fortaleza' ? GREEN : e === 'A mejorar' ? AMBER : RED;
  // Fila de encabezado (navy).
  const yHead = doc.y;
  doc.rect(izq, yHead, anchoUtil, 18).fill(NAVY);
  doc
    .fillColor('#FFFFFF')
    .font('Helvetica-Bold')
    .fontSize(9.5)
    .text('Área', izq + 6, yHead + 5, { width: colArea - 8 });
  doc.text('Madurez', izq + colArea, yHead + 5, {
    width: colPct,
    align: 'center',
  });
  doc.text('Estado', izq + colArea + colPct, yHead + 5, {
    width: colEst,
    align: 'center',
  });
  doc.y = yHead + 18;
  doc.x = izq;
  for (const fila of datos.semaforo) {
    saltoSiHaceFalta(22);
    const y0 = doc.y;
    doc.rect(izq, y0, anchoUtil, 20).fill(bgEstado(fila.estado));
    doc
      .fillColor(NAVY)
      .font('Helvetica')
      .fontSize(10)
      .text(fila.dimension, izq + 6, y0 + 5, { width: colArea - 8 });
    doc
      .fillColor(fgEstado(fila.estado))
      .font('Helvetica-Bold')
      .fontSize(10)
      .text(`${fila.porcentaje.toFixed(2)}%`, izq + colArea, y0 + 5, {
        width: colPct,
        align: 'center',
      });
    doc.text(fila.estado, izq + colArea + colPct, y0 + 5, {
      width: colEst,
      align: 'center',
    });
    doc.y = y0 + 22;
    doc.x = izq;
  }
  doc.moveDown(0.6);

  // Lo que está en juego (en plata)
  saltoSiHaceFalta(90);
  doc
    .fillColor(NAVY)
    .font('Helvetica-Bold')
    .fontSize(12)
    .text('Lo que está en juego (en plata)', izq, doc.y);
  doc.moveDown(0.4);
  const yBox = doc.y;
  const anchoBox = (anchoUtil - 12) / 2;
  doc.rect(izq, yBox, anchoBox, 64).fill(REDBG);
  doc
    .fillColor(RED)
    .font('Helvetica-Bold')
    .fontSize(20)
    .text(formatearClpMillones(datos.multaMaxClp), izq + 10, yBox + 10, {
      width: anchoBox - 20,
    });
  doc
    .fillColor(RED)
    .font('Helvetica')
    .fontSize(9)
    .text(
      `Exposición máxima a multas DT (${datos.nLegalesAbiertas} incumplimientos legales abiertos)`,
      izq + 10,
      yBox + 36,
      { width: anchoBox - 20 },
    );
  doc.rect(izq + anchoBox + 12, yBox, anchoBox, 64).fill(AMBERBG);
  doc
    .fillColor(AMBER)
    .font('Helvetica-Bold')
    .fontSize(20)
    .text(
      formatearClpMillones(datos.rotacionClp),
      izq + anchoBox + 22,
      yBox + 10,
      { width: anchoBox - 20 },
    );
  doc
    .fillColor(AMBER)
    .font('Helvetica')
    .fontSize(9)
    .text(
      'Costo anual estimado de la rotación no gestionada',
      izq + anchoBox + 22,
      yBox + 36,
      { width: anchoBox - 20 },
    );
  doc.y = yBox + 64 + 6;
  doc.x = izq;
  doc
    .fillColor(GRAY)
    .font('Helvetica')
    .fontSize(9)
    .text(
      'Ninguna de estas cifras aparece en una factura, pero ambas erosionan el margen. Son estimaciones referenciales.',
      izq,
      doc.y,
      { width: anchoUtil },
    );
  doc.moveDown(0.8);

  // Las 3 cosas que hacer esta semana (caja verde): legal + las 2 dimensiones
  // más bajas (que no sean la legal).
  const masBajas = [...datos.semaforo]
    .filter((s) => !/Cumplimiento Legal/i.test(s.dimension))
    .sort((a, b) => a.porcentaje - b.porcentaje);
  const prioridades: string[] = [];
  if (datos.nLegalesAbiertas > 0) {
    prioridades.push(
      `Cerrar los ${datos.nLegalesAbiertas} incumplimientos legales — es lo único que expone a multa hoy.`,
    );
  }
  for (const d of masBajas.slice(0, 3 - prioridades.length)) {
    prioridades.push(
      `Ordenar «${d.dimension}» — hoy en ${d.porcentaje.toFixed(2)}%, de las áreas más bajas del diagnóstico.`,
    );
  }
  if (prioridades.length > 0) {
    saltoSiHaceFalta(30 + prioridades.length * 20);
    doc
      .fillColor(NAVY)
      .font('Helvetica-Bold')
      .fontSize(12)
      .text('Las 3 cosas que hacer esta semana', izq, doc.y);
    doc.moveDown(0.3);
    const yCaja = doc.y;
    const altoCaja = 12 + prioridades.length * 22;
    doc.rect(izq, yCaja, anchoUtil, altoCaja).fill(MINTBG);
    let yItem = yCaja + 8;
    prioridades.forEach((p, i) => {
      doc
        .fillColor(NAVY)
        .font('Helvetica-Bold')
        .fontSize(10)
        .text(`${i + 1}. `, izq + 10, yItem, { continued: true });
      doc.font('Helvetica').text(p, { width: anchoUtil - 24 });
      yItem += 22;
    });
    doc.y = yCaja + altoCaja;
    doc.x = izq;
  }

  // ---------------- 4. Fortalezas ----------------
  seccion(4, 'Lo que ya está haciendo bien');
  parrafo(
    'Antes de lo que falta, lo que ya tiene ganado. Estas son sus bases: no hay que rehacer todo, sino apoyarse en lo sólido para ordenar el resto.',
    { size: 10.5 },
  );
  // Header verde.
  const yHeadF = doc.y;
  doc.rect(izq, yHeadF, anchoUtil, 26).fill(MINTBG);
  const txtHeadF = 'Lo que ya está ganado · su palanca para crecer';
  doc.font('Helvetica-Bold').fontSize(11);
  const anchoTxtHeadF = doc.widthOfString(txtHeadF);
  estrella(izq + (anchoUtil - anchoTxtHeadF) / 2 - 12, yHeadF + 13, 6, GREEN);
  doc
    .fillColor(GREEN)
    .font('Helvetica-Bold')
    .fontSize(11)
    .text(txtHeadF, izq, yHeadF + 7, {
      width: anchoUtil,
      align: 'center',
    });
  doc.y = yHeadF + 26 + 10;
  doc.x = izq;
  // Tarjetas: las 3 dimensiones más altas (sus fortalezas relativas). Siempre
  // 3 tarjetas, como en el entregable real, aunque no todas superen el 60%.
  const fortDims = [...datos.semaforo]
    .sort((a, b) => b.porcentaje - a.porcentaje)
    .slice(0, 3);
  if (fortDims.length > 0) {
    const gap = 12;
    const anchoTarjeta =
      (anchoUtil - gap * (fortDims.length - 1)) / fortDims.length;
    const yT = doc.y;
    const altoTarjeta = 100;
    fortDims.forEach((d, i) => {
      const xT = izq + i * (anchoTarjeta + gap);
      doc.rect(xT, yT, anchoTarjeta, altoTarjeta).lineWidth(1.5).stroke(MINT);
      estrella(xT + anchoTarjeta / 2, yT + 14, 6, MINT);
      doc
        .fillColor(NAVY)
        .font('Helvetica-Bold')
        .fontSize(26)
        .text(`${d.porcentaje.toFixed(2)}%`, xT, yT + 24, {
          width: anchoTarjeta,
          align: 'center',
        });
      // Nombre de dimensión: 2 líneas fijas para que no pise el label.
      doc
        .fillColor(NAVY)
        .font('Helvetica-Bold')
        .fontSize(9)
        .text(d.dimension, xT + 5, yT + 56, {
          width: anchoTarjeta - 10,
          align: 'center',
          height: 24,
          ellipsis: true,
        });
      doc
        .fillColor(GREEN)
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .text('Mantener y reforzar', xT, yT + 85, {
          width: anchoTarjeta,
          align: 'center',
        });
    });
    doc.y = yT + altoTarjeta + 8;
    doc.x = izq;
    doc
      .fillColor(GRAY)
      .font('Helvetica-Oblique')
      .fontSize(9)
      .text(
        'Estas fortalezas son la base sólida sobre la que se construye el resto del plan.',
        izq,
        doc.y,
        { width: anchoUtil, align: 'center' },
      );
    doc.moveDown(0.8);
  }
  // Bullets de fortalezas.
  for (const f of contenido.fortalezas) {
    saltoSiHaceFalta(30);
    const yFila = doc.y;
    doc.circle(izq + 4, yFila + 6, 3).fill(GREEN);
    doc
      .fillColor('#262B33')
      .font('Helvetica')
      .fontSize(10.5)
      .text(f, izq + 14, yFila, { width: anchoUtil - 14 });
    doc.moveDown(0.4);
  }
  // En resumen.
  if (contenido.resumenFortalezas) {
    doc.moveDown(0.4);
    doc
      .fillColor(NAVY)
      .font('Helvetica-Bold')
      .fontSize(10.5)
      .text('En resumen: ', izq, doc.y, { continued: true });
    doc
      .fillColor('#262B33')
      .font('Helvetica')
      .text(contenido.resumenFortalezas, { width: anchoUtil });
  }

  // ---------------- 6. Plan de acción ----------------
  seccion(5, 'Plan de acción: el problema y su solución');
  parrafo(
    'Cada brecha, ordenada por urgencia: el problema, por qué importa, la solución y cómo hacerlo.',
    { size: 10.5 },
  );
  const ordenPrioridad: PrioridadFicha[] = ['CRITICO', 'IMPORTANTE', 'MEJORA'];
  const fichas = [...contenido.planAccion].sort(
    (a, b) =>
      ordenPrioridad.indexOf(a.prioridad) - ordenPrioridad.indexOf(b.prioridad),
  );
  const linea = (etiqueta: string, texto: string, colorEtiqueta: string) => {
    doc
      .fillColor(colorEtiqueta)
      .font('Helvetica-Bold')
      .fontSize(10)
      .text(etiqueta, izq, doc.y, { continued: true });
    doc
      .fillColor('#262B33')
      .font('Helvetica')
      .text(texto, { width: anchoUtil });
    doc.moveDown(0.15);
  };
  let grupoActual: PrioridadFicha | null = null;
  for (const ficha of fichas) {
    const color = COLOR_PRIORIDAD_FICHA[ficha.prioridad] ?? AMBER;
    // Encabezado de grupo al cambiar de prioridad.
    if (ficha.prioridad !== grupoActual) {
      grupoActual = ficha.prioridad;
      saltoSiHaceFalta(30);
      doc.moveDown(0.4);
      const yG = doc.y;
      doc.circle(izq + 6, yG + 6, 6).fill(color);
      doc
        .fillColor(color)
        .font('Helvetica-Bold')
        .fontSize(12)
        .text(GRUPO_PRIORIDAD[ficha.prioridad], izq + 20, yG, {
          width: anchoUtil - 20,
        });
      doc.moveDown(0.3);
      doc.x = izq;
    }
    saltoSiHaceFalta(120);
    const yBarra = doc.y;
    doc.rect(izq, yBarra, anchoUtil, 24).fill(color);
    doc
      .fillColor('#FFFFFF')
      .font('Helvetica-Bold')
      .fontSize(11)
      .text(ficha.titulo, izq + 8, yBarra + 6, { width: anchoUtil * 0.7 });
    // Plazo a la derecha, en itálica.
    doc
      .fillColor('#FFFFFF')
      .font('Helvetica-Oblique')
      .fontSize(9)
      .text(ficha.plazo, izq + anchoUtil * 0.7, yBarra + 7, {
        width: anchoUtil * 0.3 - 8,
        align: 'right',
      });
    doc.y = yBarra + 24 + 6;
    doc.x = izq;
    linea('El problema: ', ficha.problema, NAVY);
    linea('Por qué importa: ', ficha.porQueImporta, NAVY);
    linea('La solución, qué hacer: ', ficha.solucion, NAVY);
    linea('Cómo hacerlo, paso a paso: ', ficha.comoHacerlo, GREEN);
    doc.moveDown(0.7);
  }

  // ---------------- 7. Estructura de RR.HH. ----------------
  seccion(6, 'La estructura de RR.HH. que necesita');
  parrafo(
    'Una pregunta que toda empresa debería hacerse: ¿cuánta gente de RR.HH. necesito? El punto no es armar un gran departamento, sino que alguien sea claramente responsable de las personas —con tiempo protegido, criterio técnico y respaldo adecuado.',
    { size: 10.5 },
  );
  // Caja mint "El estándar" con el nº recomendado (fórmula).
  const textoEstandar = `El estándar (SHRM y Bloomberg). En promedio hay entre 1,4 y 1,7 personas de RR.HH. por cada 100 trabajadores; en empresas pequeñas sube a 2–3 por cada 100. Para una dotación de ${datos.nTrabajadores} trabajadores, el estándar se traduce en cerca de ${datos.estructuraRecomendada} persona(s) dedicada(s) a la gestión de personas —que suele compartir funciones con administración o remuneraciones—, apoyada por especialistas externos.`;
  saltoSiHaceFalta(80);
  const yEst = doc.y;
  const altoEst =
    doc.heightOfString(textoEstandar, { width: anchoUtil - 28 }) + 20;
  doc.rect(izq, yEst, anchoUtil, altoEst).fill(MINTBG);
  doc.rect(izq, yEst, 4, altoEst).fill(MINT);
  doc
    .fillColor('#262B33')
    .font('Helvetica')
    .fontSize(10)
    .text(textoEstandar, izq + 14, yEst + 10, { width: anchoUtil - 28 });
  doc.y = yEst + altoEst;
  doc.x = izq;
  doc.moveDown(0.8);
  // Camino A / Camino B (texto fijo).
  doc
    .fillColor(NAVY)
    .font('Helvetica-Bold')
    .fontSize(10)
    .text('Camino A: ', izq, doc.y, { continued: true });
  doc
    .fillColor('#262B33')
    .font('Helvetica')
    .text(
      'un responsable cuya tarea principal sea personas, con tiempo protegido y reporte directo a Gerencia.',
      { width: anchoUtil },
    );
  doc.moveDown(0.2);
  doc
    .fillColor(NAVY)
    .font('Helvetica-Bold')
    .fontSize(10)
    .text('Camino B: ', izq, doc.y, { continued: true });
  doc
    .fillColor('#262B33')
    .font('Helvetica')
    .text(
      'si hoy no es viable un cargo exclusivo, redistribuir la carga administrativa y contable o externalizarla, de modo que esa persona eleve su dedicación a RR.HH. a una proporción significativa.',
      { width: anchoUtil },
    );
  doc.moveDown(0.8);
  // Organigrama recomendado (dibujo determinístico).
  saltoSiHaceFalta(150);
  const cajaOrg = (
    x: number,
    y: number,
    w: number,
    h: number,
    titulo: string,
    sub: string,
    opts: { relleno?: string; borde?: string; punteado?: boolean } = {},
  ) => {
    if (opts.relleno) doc.rect(x, y, w, h).fill(opts.relleno);
    if (opts.borde) {
      doc.rect(x, y, w, h).lineWidth(1.5);
      if (opts.punteado) doc.dash(2, { space: 2 });
      doc.stroke(opts.borde);
      doc.undash();
    }
    const colorTxt = opts.relleno === NAVY ? '#FFFFFF' : NAVY;
    doc
      .fillColor(colorTxt)
      .font('Helvetica-Bold')
      .fontSize(9.5)
      .text(titulo, x, y + (sub ? 8 : h / 2 - 5), {
        width: w,
        align: 'center',
      });
    if (sub)
      doc
        .fillColor(opts.relleno === NAVY ? '#CFD8EA' : GRAY)
        .font('Helvetica')
        .fontSize(7.5)
        .text(sub, x + 4, y + 20, { width: w - 8, align: 'center' });
  };
  const cx = izq + anchoUtil / 2;
  let yOrg = doc.y + 4;
  cajaOrg(cx - 80, yOrg, 160, 26, 'Gerencia General', '', { relleno: NAVY });
  doc
    .moveTo(cx, yOrg + 26)
    .lineTo(cx, yOrg + 40)
    .stroke('#9FB0D0');
  yOrg += 40;
  cajaOrg(
    cx - 120,
    yOrg,
    240,
    34,
    'Responsable de Gestión de Personas',
    `${datos.estructuraRecomendada} persona(s) dedicada(s) a personas`,
    { borde: MINT },
  );
  doc
    .moveTo(cx, yOrg + 34)
    .lineTo(cx, yOrg + 48)
    .stroke('#9FB0D0');
  yOrg += 48;
  doc
    .fillColor(GRAY)
    .font('Helvetica')
    .fontSize(7.5)
    .text('Apoyo externo y herramientas', izq, yOrg - 2, {
      width: anchoUtil,
      align: 'center',
    });
  yOrg += 10;
  const anchoApoyo = (anchoUtil - 24) / 3;
  const apoyos: [string, string][] = [
    ['Asesoría legal', 'laboral (externa)'],
    ['Remuneraciones', 'payroll / servicio'],
    ['Suite HR', 'herramientas y método'],
  ];
  apoyos.forEach(([t, s], i) => {
    cajaOrg(izq + i * (anchoApoyo + 12), yOrg, anchoApoyo, 30, t, s, {
      borde: LINE,
      punteado: true,
    });
  });
  doc.y = yOrg + 30 + 10;
  doc.x = izq;
  parrafo(
    'Lo importante no es el número, sino que exista un dueño claro del tema. Cuando RR.HH. se reparte entre la gerencia, el contador y lo que vaya saliendo, se pierde criterio técnico y ahí aparecen justo las brechas que muestra este diagnóstico. Un responsable definido, con apoyo legal externo y herramientas, ordena eso sin inflar la estructura.',
    { size: 10 },
  );
  doc
    .fillColor(GRAY)
    .font('Helvetica-Oblique')
    .fontSize(8.5)
    .text(
      'Nota: la recomendación es referencial. El primer paso concreto es definir quién es el responsable, con qué tiempo protegido y con qué funciones.',
      izq,
      doc.y,
      { width: anchoUtil },
    );

  // ---------------- 8. Hoja de ruta de un vistazo ----------------
  seccion(7, 'Hoja de ruta de un vistazo');
  parrafo(
    'El orden importa: primero se cierra el riesgo legal, luego se ordenan los fundamentos, después se consolida y mide, y por último se avanza a lo estratégico. El detalle acción por acción va en la Carta Gantt.',
    { size: 10.5 },
  );
  // Tabla con encabezado navy y columna "Horizonte" coloreada por fase
  // (rojo → ámbar → verde), como en el entregable real.
  const colH = anchoUtil * 0.22;
  const colF = anchoUtil * 0.26;
  const colL = anchoUtil - colH - colF;
  const bgFase = [REDBG, AMBERBG, MINTBG, MINTBG, MINTBG];
  // Encabezado.
  const yHeadHR = doc.y;
  doc.rect(izq, yHeadHR, anchoUtil, 18).fill(NAVY);
  doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(9.5);
  doc.text('Horizonte', izq + 8, yHeadHR + 5, { width: colH - 12 });
  doc.text('Foco', izq + colH + 8, yHeadHR + 5, { width: colF - 12 });
  doc.text('Qué se logra', izq + colH + colF + 8, yHeadHR + 5, {
    width: colL - 14,
  });
  doc.y = yHeadHR + 18;
  doc.x = izq;
  HORIZONTES.forEach(([horizonte, foco, logro], i) => {
    // El Mes 1 lidera con la cifra real de exposición que se elimina al cerrar
    // el riesgo legal (determinística); el resto es texto fijo.
    const logroFinal =
      horizonte === 'Mes 1' && datos.multaMaxClp > 0
        ? `Cierra el riesgo de multa: hasta ${formatearClpMillones(datos.multaMaxClp)} de exposición eliminados.`
        : logro;
    saltoSiHaceFalta(38);
    const y0 = doc.y;
    const alto = 34;
    // Celda Horizonte coloreada + borde de fila + separadores.
    doc.rect(izq, y0, colH, alto).fill(bgFase[i] ?? ICE);
    doc.rect(izq, y0, anchoUtil, alto).lineWidth(0.5).stroke(LINE);
    doc
      .moveTo(izq + colH, y0)
      .lineTo(izq + colH, y0 + alto)
      .stroke(LINE);
    doc
      .moveTo(izq + colH + colF, y0)
      .lineTo(izq + colH + colF, y0 + alto)
      .stroke(LINE);
    doc
      .fillColor(NAVY)
      .font('Helvetica-Bold')
      .fontSize(10)
      .text(horizonte, izq + 8, y0 + 6, { width: colH - 12 });
    doc
      .fillColor(GREEN)
      .font('Helvetica-Bold')
      .fontSize(10)
      .text(foco, izq + colH + 8, y0 + 6, { width: colF - 12 });
    doc
      .fillColor('#262B33')
      .font('Helvetica')
      .fontSize(9)
      .text(logroFinal, izq + colH + colF + 8, y0 + 5, { width: colL - 14 });
    doc.y = y0 + alto + 3;
    doc.x = izq;
  });

  // Contexto de mercado (referencial): 2 viñetas de boilerplate.
  doc.moveDown(0.6);
  saltoSiHaceFalta(30 + CONTEXTO_MERCADO.length * 34);
  doc
    .fillColor(NAVY)
    .font('Helvetica-Bold')
    .fontSize(11)
    .text('Contexto de mercado (referencial)', izq, doc.y);
  doc.moveDown(0.4);
  for (const nota of CONTEXTO_MERCADO) {
    saltoSiHaceFalta(34);
    const yFila = doc.y;
    doc.circle(izq + 4, yFila + 6, 3).fill(MINT);
    doc
      .fillColor('#45505f')
      .font('Helvetica')
      .fontSize(9.5)
      .text(nota, izq + 14, yFila, { width: anchoUtil - 14, align: 'justify' });
    doc.moveDown(0.5);
  }

  // ---------------- 9. Conclusión ----------------
  seccion(8, 'Conclusión y próximos pasos');
  parrafo(contenido.conclusion);
  // Pasos a seguir: lista estructurada (cuándo → acción), de la IA.
  if (contenido.pasosASeguir?.length) {
    doc.moveDown(0.2);
    doc
      .fillColor(NAVY)
      .font('Helvetica-Bold')
      .fontSize(12)
      .text('Pasos a seguir', izq, doc.y);
    doc.moveDown(0.4);
    for (const paso of contenido.pasosASeguir) {
      saltoSiHaceFalta(26);
      const yFila = doc.y;
      doc.circle(izq + 4, yFila + 6, 3).fill(GREEN);
      doc
        .fillColor(NAVY)
        .font('Helvetica-Bold')
        .fontSize(10)
        .text(`${paso.cuando}: `, izq + 14, yFila, { continued: true });
      doc
        .fillColor('#262B33')
        .font('Helvetica')
        .text(paso.accion, { width: anchoUtil - 14 });
      doc.moveDown(0.35);
    }
  }

  // Caja "¿Cómo avanzamos?" (navy con contacto), como en el entregable real.
  doc.moveDown(0.6);
  const txtComo = `PPT HR Solutions puede acompañar a ${empresa.razonSocial} a ejecutar este plan —desde cerrar lo urgente hasta instalar capacidades que perduren—, al ritmo y con el alcance que defina la empresa.`;
  doc.font('Helvetica').fontSize(10);
  const altoTxtComo = doc.heightOfString(txtComo, { width: anchoUtil - 28 });
  const altoBoxComo = 52 + altoTxtComo;
  saltoSiHaceFalta(altoBoxComo + 6);
  const yBoxComo = doc.y;
  doc.rect(izq, yBoxComo, anchoUtil, altoBoxComo).fill(NAVY);
  doc
    .fillColor(MINT)
    .font('Helvetica-Bold')
    .fontSize(12)
    .text('¿Cómo avanzamos?', izq + 14, yBoxComo + 10, {
      width: anchoUtil - 28,
    });
  doc
    .fillColor('#FFFFFF')
    .font('Helvetica')
    .fontSize(10)
    .text(txtComo, izq + 14, yBoxComo + 30, { width: anchoUtil - 28 });
  doc
    .fillColor('#CFD8EA')
    .font('Helvetica')
    .fontSize(8.5)
    .text(CONTACTO_PPTHR, izq + 14, yBoxComo + 30 + altoTxtComo + 6, {
      width: anchoUtil - 28,
    });
  doc.y = yBoxComo + altoBoxComo;
  doc.x = izq;

  doc.moveDown(0.5);
  doc
    .fillColor(GRAY)
    .font('Helvetica-Oblique')
    .fontSize(8)
    .text(NOTA_LEGAL, izq, doc.y, { width: anchoUtil, align: 'justify' });

  // ---------------- 10. Quiénes somos ----------------
  seccion(9, 'Quiénes somos');
  parrafo(QUIENES_SOMOS);

  // Quién está detrás: foto del fundador (izquierda) + bio (derecha).
  doc.moveDown(0.2);
  const yBloque = doc.y;
  const anchoFoto = 120;
  const altoFoto = 180; // foto 640x960 → ratio 3:2
  const xBio = izq + anchoFoto + 16;
  const anchoBio = anchoUtil - anchoFoto - 16;
  doc.image(assetPath('patricio.png'), izq, yBloque, {
    width: anchoFoto,
    height: altoFoto,
  });
  doc
    .fillColor(NAVY)
    .font('Helvetica-Bold')
    .fontSize(12)
    .text('Quién está detrás', xBio, yBloque, { width: anchoBio });
  doc.moveDown(0.3);
  doc
    .fillColor('#262B33')
    .font('Helvetica')
    .fontSize(9.5)
    .text(BIO_PATRICIO, xBio, doc.y, { width: anchoBio, align: 'justify' });
  // Continuar bajo el más alto de los dos (foto o bio).
  doc.y = Math.max(yBloque + altoFoto, doc.y) + 12;
  doc.x = izq;

  // Trayectoria: línea de tiempo + caja "Industrias de alta dotación" (imagen).
  doc
    .fillColor(NAVY)
    .font('Helvetica-Bold')
    .fontSize(12)
    .text('Trayectoria', izq, doc.y);
  doc.moveDown(0.4);
  const anchoTray = anchoUtil;
  const altoTray = Math.round((anchoTray * 660) / 1360); // ratio de trayectoria.png
  saltoSiHaceFalta(altoTray + 10);
  doc.image(assetPath('trayectoria.png'), izq, doc.y, { width: anchoTray });
  doc.y += altoTray + 12;
  doc.x = izq;

  // Formación.
  doc
    .fillColor(NAVY)
    .font('Helvetica-Bold')
    .fontSize(11)
    .text('Formación', izq, doc.y);
  doc.moveDown(0.4);
  for (const item of FORMACION_PATRICIO) {
    saltoSiHaceFalta(22);
    const yFila = doc.y;
    doc.circle(izq + 4, yFila + 6, 3).fill(GREEN);
    doc
      .fillColor('#262B33')
      .font('Helvetica')
      .fontSize(10)
      .text(item, izq + 14, yFila, { width: anchoUtil - 14 });
    doc.moveDown(0.35);
  }
  doc.moveDown(0.3);
  parrafo(QUIENES_SOMOS_CIERRE, { size: 10 });

  // Footer en cada página menos la portada (se dibuja al final sobre las
  // páginas ya bufferizadas, para no disparar auto-paginación).
  const rango = doc.bufferedPageRange();
  for (let i = 1; i < rango.count; i++) {
    doc.switchToPage(rango.start + i);
    // Anular el margen inferior evita que escribir tan abajo dispare una
    // página nueva.
    const margenPrevio = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc
      .fillColor(GRAY)
      .font('Helvetica')
      .fontSize(8)
      .text(
        `PPT HR Solutions  ·  Confidencial  ·  ${empresa.razonSocial}  ·  Página ${i + 1}`,
        izq,
        doc.page.height - 34,
        { width: anchoUtil, align: 'right', lineBreak: false },
      );
    doc.page.margins.bottom = margenPrevio;
  }

  doc.end();
  return fin;
}

// ==================== HOJA DE RUTA (PPTX) ====================

export async function renderPptx(
  contenido: HojaRutaContenido,
  empresa: EmpresaContexto,
): Promise<Buffer> {
  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: 'PPTHR', width: 13.33, height: 7.5 });
  pptx.layout = 'PPTHR';

  function pie(slide: PptxGenJS.Slide, numero: number) {
    slide.addText(
      `${empresa.razonSocial}  ·  Hoja de Ruta  ·  PPT HR Solutions`,
      {
        x: 0.4,
        y: 7.1,
        w: 10,
        h: 0.3,
        fontSize: 8,
        color: GRAY.replace('#', ''),
      },
    );
    slide.addText(String(numero), {
      x: 12.6,
      y: 7.1,
      w: 0.4,
      h: 0.3,
      fontSize: 8,
      color: GRAY.replace('#', ''),
      align: 'right',
    });
  }

  // Slide 1: portada
  const s1 = pptx.addSlide();
  s1.background = { color: NAVY.replace('#', '') };
  s1.addText('HOJA DE RUTA', {
    x: 0.7,
    y: 2.4,
    w: 11.9,
    h: 0.9,
    fontSize: 36,
    bold: true,
    color: 'FFFFFF',
  });
  s1.addText('Plan de acción · de las brechas a resultados medibles', {
    x: 0.7,
    y: 3.2,
    w: 11.9,
    h: 0.5,
    fontSize: 16,
    color: MINT.replace('#', ''),
  });
  s1.addText(contenido.portada.empresa || empresa.razonSocial, {
    x: 0.7,
    y: 4.3,
    w: 11.9,
    h: 0.5,
    fontSize: 20,
    bold: true,
    color: 'FFFFFF',
  });
  s1.addText(
    `Nivel de madurez global: ${contenido.portada.nivelMadurezGlobal}  ·  ${contenido.portada.fecha}`,
    {
      x: 0.7,
      y: 4.85,
      w: 11.9,
      h: 0.4,
      fontSize: 12,
      color: 'C3D0E8',
    },
  );

  // Slide 2: punto de partida
  const s2 = pptx.addSlide();
  s2.addText('Punto de partida', {
    x: 0.5,
    y: 0.35,
    w: 12,
    h: 0.6,
    fontSize: 24,
    bold: true,
    color: NAVY.replace('#', ''),
  });
  s2.addText('Nivel de madurez por dimensión, antes de empezar el plan.', {
    x: 0.5,
    y: 0.95,
    w: 12,
    h: 0.4,
    fontSize: 12,
    color: GRAY.replace('#', ''),
  });
  const filasPunto: PptxGenJS.TableRow[] = [
    [
      {
        text: 'Dimensión',
        options: {
          bold: true,
          color: 'FFFFFF',
          fill: { color: NAVY.replace('#', '') },
        },
      },
      {
        text: 'Nivel',
        options: {
          bold: true,
          color: 'FFFFFF',
          fill: { color: NAVY.replace('#', '') },
        },
      },
    ],
    ...contenido.puntoDePartida.map((d): PptxGenJS.TableRow => [
      { text: d.dimension },
      { text: String(d.nivel) },
    ]),
  ];
  s2.addTable(filasPunto, {
    x: 0.5,
    y: 1.5,
    w: 12,
    fontSize: 11,
    border: { type: 'solid', color: 'D9DEE6', pt: 0.5 },
    autoPage: false,
  });
  pie(s2, 2);

  function slideEtapa(
    titulo: string,
    subtitulo: string,
    acciones: { accion: string; dimension: string; responsable: string }[],
    numero: number,
  ) {
    const s = pptx.addSlide();
    s.addText(titulo, {
      x: 0.5,
      y: 0.35,
      w: 12,
      h: 0.6,
      fontSize: 24,
      bold: true,
      color: NAVY.replace('#', ''),
    });
    s.addText(subtitulo, {
      x: 0.5,
      y: 0.95,
      w: 12,
      h: 0.4,
      fontSize: 12,
      color: GRAY.replace('#', ''),
    });
    const filas: PptxGenJS.TableRow[] = [
      [
        {
          text: 'Acción',
          options: {
            bold: true,
            color: 'FFFFFF',
            fill: { color: NAVY.replace('#', '') },
          },
        },
        {
          text: 'Dimensión',
          options: {
            bold: true,
            color: 'FFFFFF',
            fill: { color: NAVY.replace('#', '') },
          },
        },
        {
          text: 'Responsable',
          options: {
            bold: true,
            color: 'FFFFFF',
            fill: { color: NAVY.replace('#', '') },
          },
        },
      ],
      ...acciones.map((a): PptxGenJS.TableRow => [
        { text: a.accion },
        { text: a.dimension },
        { text: a.responsable },
      ]),
    ];
    s.addTable(filas, {
      x: 0.5,
      y: 1.5,
      w: 12,
      colW: [6.5, 3, 2.5],
      fontSize: 10,
      border: { type: 'solid', color: 'D9DEE6', pt: 0.5 },
      autoPage: false,
    });
    pie(s, numero);
  }

  slideEtapa(
    'Etapa 1 · Mes 1',
    'Ordenar lo básico: las acciones de mayor impacto y menor esfuerzo.',
    contenido.etapa1MesUno,
    3,
  );
  slideEtapa(
    'Etapa 2 · Meses 2 a 6',
    'Construir base: acciones por dimensión priorizada.',
    contenido.etapa2Meses2a6,
    4,
  );
  slideEtapa(
    'Etapa 3 · 6 meses a 2 años',
    'Profesionalizar: acciones de mediano y largo plazo.',
    contenido.etapa3SeisMesesADosAnios,
    5,
  );

  // Slide cierre
  const s6 = pptx.addSlide();
  s6.background = { color: NAVY.replace('#', '') };
  s6.addText('¿Cómo avanzamos?', {
    x: 0.7,
    y: 2.6,
    w: 11.9,
    h: 0.7,
    fontSize: 28,
    bold: true,
    color: MINT.replace('#', ''),
  });
  s6.addText(contenido.cierre, {
    x: 0.7,
    y: 3.4,
    w: 11.9,
    h: 2,
    fontSize: 14,
    color: 'FFFFFF',
  });

  const buffer = (await pptx.write({ outputType: 'nodebuffer' })) as Buffer;
  return buffer;
}

// ==================== CARTA GANTT (XLSX) ====================

const COLOR_PRIORIDAD: Record<string, string> = {
  Alta: 'FFF8DAD7',
  Media: 'FFFBEFD6',
  Baja: 'FFD6F3E6',
};

const FASES_GANTT: { key: FaseGantt; titulo: string }[] = [
  {
    key: 'CUMPLIMIENTO',
    titulo: 'FASE 1 · CUMPLIMIENTO LEGAL · obligatorio ahora',
  },
  {
    key: 'FUNDAMENTOS',
    titulo: 'FASE 2 · LA CASA ORDENADA · el estándar para su tamaño',
  },
  {
    key: 'RECOMENDABLES',
    titulo: 'FASE 3 · RECOMENDABLES · según crezca la empresa',
  },
];

const ESTADOS_GANTT = ['Pendiente', 'En curso', 'Listo', 'Atrasado'];

export async function renderXlsx(
  contenido: GanttContenido,
  empresa: EmpresaContexto,
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const NCOLS = 21; // A..U ( #, Acción, Dim, Prio, Resp, Inicio, Dur, Estado, %, M1..M12 )
  const hoja = workbook.addWorksheet('Carta Gantt', {
    views: [{ state: 'frozen', ySplit: 8 }],
  });

  const navy = 'FF13243F';
  const fill = (argb: string) =>
    ({ type: 'pattern', pattern: 'solid', fgColor: { argb } }) as const;

  // Anchos: primeras 9 columnas + 12 columnas estrechas de meses.
  [5, 54, 20, 10, 20, 9, 9, 12, 10].forEach(
    (w, i) => (hoja.getColumn(i + 1).width = w),
  );
  for (let c = 10; c <= NCOLS; c++) hoja.getColumn(c).width = 4.5;

  // ---- Tabla (se escribe primero para conocer los rangos de filas) ----
  const HEADER_ROW = 8;
  const headers = [
    '#',
    'Acción · paso a paso',
    'Dimensión',
    'Prioridad',
    'Responsable',
    'Inicio (mes)',
    'Dur. (sem)',
    'Estado',
    '% Avance',
  ];
  const hr = hoja.getRow(HEADER_ROW);
  headers.forEach((h, i) => (hr.getCell(i + 1).value = h));
  for (let m = 1; m <= 12; m++) hr.getCell(9 + m).value = `M${m}`;
  hr.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 9 };
    cell.fill = fill(navy);
    cell.alignment = {
      vertical: 'middle',
      horizontal: 'center',
      wrapText: true,
    };
  });
  hr.height = 24;

  let fila = HEADER_ROW + 1;
  let n = 0;
  const taskRows: number[] = [];
  const rangoFase: Record<FaseGantt, [number, number] | null> = {
    CUMPLIMIENTO: null,
    FUNDAMENTOS: null,
    RECOMENDABLES: null,
  };

  for (const fase of FASES_GANTT) {
    const tareas = contenido.tareas
      .filter((t) => t.fase === fase.key)
      .sort((a, b) => a.inicioMes - b.inicioMes);
    if (tareas.length === 0) continue;

    // Encabezado de fase (fila combinada).
    hoja.mergeCells(fila, 1, fila, NCOLS);
    const fh = hoja.getRow(fila).getCell(1);
    fh.value = fase.titulo;
    fh.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    fh.fill = fill('FF1F3A5F');
    fh.alignment = { vertical: 'middle', indent: 1 };
    hoja.getRow(fila).height = 18;
    fila++;

    const desde = fila;
    for (const t of tareas) {
      n++;
      const row = hoja.getRow(fila);
      row.getCell(1).value = n;
      row.getCell(2).value = {
        richText: [
          {
            text: t.tarea + (t.pasos?.length ? '\n' : ''),
            font: { bold: true, size: 10, color: { argb: navy } },
          },
          {
            text: (t.pasos ?? []).join('\n'),
            font: { size: 9, color: { argb: 'FF45505F' } },
          },
        ],
      };
      row.getCell(3).value = t.dimension;
      row.getCell(4).value = t.prioridad;
      row.getCell(5).value = t.responsable;
      row.getCell(6).value = t.inicioMes;
      row.getCell(7).value = t.duracionSemanas;
      row.getCell(8).value = 'Pendiente';
      row.getCell(9).value = 0;
      row.getCell(9).numFmt = '0"%"';
      // Barra de tiempo por mes (según inicio + duración).
      const durMeses = Math.max(1, Math.ceil(t.duracionSemanas / 4.345));
      const finMes = Math.min(12, t.inicioMes + durMeses - 1);
      for (let m = t.inicioMes; m <= finMes; m++) {
        if (m >= 1 && m <= 12) {
          row.getCell(9 + m).fill = fill(COLOR_PRIORIDAD[t.prioridad] ?? 'FFD6F3E6');
        }
      }
      // Alineaciones y color de prioridad.
      row.getCell(1).alignment = { vertical: 'top', horizontal: 'center' };
      [2, 3, 5].forEach(
        (c) => (row.getCell(c).alignment = { vertical: 'top', wrapText: true }),
      );
      [4, 6, 7, 8, 9].forEach(
        (c) =>
          (row.getCell(c).alignment = {
            vertical: 'top',
            horizontal: 'center',
          }),
      );
      if (COLOR_PRIORIDAD[t.prioridad]) {
        row.getCell(4).fill = fill(COLOR_PRIORIDAD[t.prioridad]);
      }
      row.height = Math.max(38, 12 * (1 + (t.pasos?.length ?? 0)));
      taskRows.push(fila);
      fila++;
    }
    rangoFase[fase.key] = [desde, fila - 1];
  }

  const primera = taskRows[0] ?? HEADER_ROW + 1;
  const ultima = taskRows[taskRows.length - 1] ?? HEADER_ROW + 1;

  // Validación de Estado (lista) en cada tarea.
  for (const r of taskRows) {
    hoja.getCell(`H${r}`).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: [`"${ESTADOS_GANTT.join(',')}"`],
    };
  }
  // Formato condicional del Estado (color por valor).
  const reglaCF = (text: string, argb: string, priority: number) => ({
    type: 'containsText' as const,
    operator: 'containsText' as const,
    text,
    priority,
    style: { fill: fill(argb) },
  });
  hoja.addConditionalFormatting({
    ref: `H${primera}:H${ultima}`,
    rules: [
      reglaCF('Atrasado', 'FFF8DAD7', 1),
      reglaCF('En curso', 'FFFBEFD6', 2),
      reglaCF('Listo', 'FFD6F3E6', 3),
    ],
  });

  // ---- Cuadro de mando (arriba, con fórmulas que leen la tabla) ----
  const rEstado = `H${primera}:H${ultima}`;
  const rAvance = `I${primera}:I${ultima}`;
  const rNum = `A${primera}:A${ultima}`;
  hoja.mergeCells('A1:U1');
  const t1 = hoja.getCell('A1');
  t1.value = `CUADRO DE MANDO · Avance del Plan — ${empresa.razonSocial}`;
  t1.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 13 };
  t1.fill = fill(navy);
  t1.alignment = { vertical: 'middle', indent: 1 };
  hoja.getRow(1).height = 26;
  hoja.mergeCells('A2:U2');
  const t2 = hoja.getCell('A2');
  t2.value =
    'Se alimenta solo desde la tabla de abajo: actualiza «Estado» y «% Avance» de cada tarea y estos indicadores se recalculan.';
  t2.font = { italic: true, color: { argb: 'FF5B6B85' }, size: 9 };
  t2.alignment = { indent: 1 };

  // KPIs globales: etiqueta (fila 3) + valor (fila 4), en bloques combinados.
  const kpis: [string, string, string, boolean][] = [
    ['A:B', 'Avance global', `=IFERROR(AVERAGE(${rAvance}),0)`, true],
    ['C:D', 'En curso', `=COUNTIF(${rEstado},"En curso")`, false],
    ['E:F', 'Pendientes', `=COUNTIF(${rEstado},"Pendiente")`, false],
    ['G:H', 'Atrasadas', `=COUNTIF(${rEstado},"Atrasado")`, false],
    ['I:J', 'Total tareas', `=COUNT(${rNum})`, false],
  ];
  for (const [rango, label, formula, esPct] of kpis) {
    const [a, b] = rango.split(':');
    hoja.mergeCells(`${a}3:${b}3`);
    const lc = hoja.getCell(`${a}3`);
    lc.value = label;
    lc.font = { bold: true, size: 9, color: { argb: 'FF5B6B85' } };
    lc.alignment = { horizontal: 'center' };
    hoja.mergeCells(`${a}4:${b}4`);
    const vc = hoja.getCell(`${a}4`);
    vc.value = { formula, result: 0 } as ExcelJS.CellFormulaValue;
    vc.font = { bold: true, size: 16, color: { argb: navy } };
    vc.alignment = { horizontal: 'center' };
    if (esPct) vc.numFmt = '0"%"';
  }

  // Avance por fase: etiqueta (fila 6) + valor (fila 7).
  const bloquesFase: [string, FaseGantt, string][] = [
    ['A:C', 'CUMPLIMIENTO', 'Fase 1 · Cumplimiento legal'],
    ['D:F', 'FUNDAMENTOS', 'Fase 2 · La casa ordenada'],
    ['G:J', 'RECOMENDABLES', 'Fase 3 · Recomendables'],
  ];
  for (const [rango, key, label] of bloquesFase) {
    const [a, b] = rango.split(':');
    hoja.mergeCells(`${a}6:${b}6`);
    const lc = hoja.getCell(`${a}6`);
    lc.value = label;
    lc.font = { size: 9, color: { argb: 'FF45505F' } };
    lc.alignment = { horizontal: 'center' };
    hoja.mergeCells(`${a}7:${b}7`);
    const rg = rangoFase[key];
    const vc = hoja.getCell(`${a}7`);
    vc.value = rg
      ? ({
          formula: `=IFERROR(AVERAGE(I${rg[0]}:I${rg[1]}),0)`,
          result: 0,
        } as ExcelJS.CellFormulaValue)
      : 0;
    vc.numFmt = '0"%"';
    vc.font = { bold: true, size: 12, color: { argb: 'FF0B7A5E' } };
    vc.alignment = { horizontal: 'center' };
  }

  hoja.autoFilter = {
    from: { row: HEADER_ROW, column: 1 },
    to: { row: HEADER_ROW, column: 9 },
  };

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}
