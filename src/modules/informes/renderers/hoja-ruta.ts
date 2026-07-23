import PptxGenJS from 'pptxgenjs';
import { type DatosDeterministas } from '../informes.datos';
import {
  NAVY,
  MINT,
  GREEN,
  RED,
  AMBER,
  GRAY,
  CONTACTO_PPTHR,
  type EmpresaContexto,
} from './shared';

export type GrupoSmart = 'CUMPLIMIENTO_LEGAL' | 'FUNDAMENTOS' | 'MEDICION';

export interface AccionSmart {
  grupo: GrupoSmart;
  accion: string;
  especifico: string; // S — qué exactamente
  indicador: string; // M — cómo se mide
  alcanzable: string; // A — con qué recurso realista
  relevante: string; // R — por qué importa
  plazo: string; // T — plazo
  responsable: string;
}

export interface HojaRutaContenido {
  portada: { empresa: string; nivelMadurezGlobal: string; fecha: string };
  accionesPrioritarias: AccionSmart[];
  accionesRecomendables: {
    accion: string;
    especifico: string;
    indicador: string;
    alcanzable: string;
    relevante: string;
    cuando: string;
  }[];
  accionesCondicionales: { accion: string; aplicaSi: string }[];
  cierre: string;
}

// ==================== HOJA DE RUTA (PPTX) ====================

const GRUPOS_SMART: { key: GrupoSmart; label: string }[] = [
  {
    key: 'CUMPLIMIENTO_LEGAL',
    label: 'CUMPLIMIENTO LEGAL · obligatorio ahora',
  },
  { key: 'FUNDAMENTOS', label: 'FUNDAMENTOS · la casa ordenada' },
  { key: 'MEDICION', label: 'MEDICIÓN · KPIs y seguimiento' },
];

export async function renderPptx(
  contenido: HojaRutaContenido,
  empresa: EmpresaContexto,
  datos: DatosDeterministas,
): Promise<Buffer> {
  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: 'PPTHR', width: 13.33, height: 7.5 });
  pptx.layout = 'PPTHR';

  const cNavy = NAVY.replace('#', '');
  const cMint = MINT.replace('#', '');
  const cGreen = GREEN.replace('#', '');
  const cRed = RED.replace('#', '');
  const cAmber = AMBER.replace('#', '');
  const cGray = GRAY.replace('#', '');
  const cLine = 'D9DEE6';
  const W = 'FFFFFF';

  function pie(slide: PptxGenJS.Slide, numero: number) {
    slide.addText(
      `${empresa.razonSocial}  ·  Hoja de Ruta  ·  PPT HR Solutions`,
      {
        x: 0.4,
        y: 7.15,
        w: 10,
        h: 0.3,
        fontSize: 8,
        color: cGray,
      },
    );
    slide.addText(String(numero), {
      x: 12.5,
      y: 7.15,
      w: 0.4,
      h: 0.3,
      fontSize: 8,
      color: cGray,
      align: 'right',
    });
  }

  function encabezado(slide: PptxGenJS.Slide, titulo: string, sub: string) {
    slide.addText(titulo, {
      x: 0.5,
      y: 0.3,
      w: 12.3,
      h: 0.55,
      fontSize: 23,
      bold: true,
      color: cNavy,
    });
    slide.addText(sub, {
      x: 0.5,
      y: 0.92,
      w: 12.3,
      h: 0.5,
      fontSize: 12,
      color: cGray,
    });
  }

  // ── Slide 1: portada ──────────────────────────────────────────────────────
  const s1 = pptx.addSlide();
  s1.background = { color: cNavy };
  s1.addText('HOJA DE RUTA', {
    x: 0.7,
    y: 2.1,
    w: 11.9,
    h: 0.9,
    fontSize: 40,
    bold: true,
    color: W,
  });
  s1.addText('Plan de acción · de las brechas a resultados medibles', {
    x: 0.7,
    y: 2.95,
    w: 11.9,
    h: 0.5,
    fontSize: 16,
    color: cMint,
  });
  s1.addText('Preparado para', {
    x: 0.7,
    y: 3.9,
    w: 11.9,
    h: 0.3,
    fontSize: 11,
    italic: true,
    color: 'A9B6C4',
  });
  s1.addText(contenido.portada.empresa || empresa.razonSocial, {
    x: 0.7,
    y: 4.2,
    w: 11.9,
    h: 0.5,
    fontSize: 22,
    bold: true,
    color: W,
  });
  s1.addText(
    `${empresa.tamano} · ${empresa.sector} · ${contenido.portada.fecha}`,
    { x: 0.7, y: 4.8, w: 11.9, h: 0.4, fontSize: 12, color: 'C3D0E8' },
  );
  s1.addText(
    `Nivel de madurez global: ${contenido.portada.nivelMadurezGlobal}`,
    {
      x: 0.7,
      y: 5.2,
      w: 11.9,
      h: 0.4,
      fontSize: 12,
      bold: true,
      color: cMint,
    },
  );
  s1.addText(CONTACTO_PPTHR, {
    x: 0.7,
    y: 6.7,
    w: 11.9,
    h: 0.4,
    fontSize: 10,
    color: 'A9B6C4',
  });

  // ── Slide 2: método 6R · dónde estamos ────────────────────────────────────
  const s2 = pptx.addSlide();
  encabezado(
    s2,
    'El método 6R · dónde estamos',
    'El Informe Ejecutivo ya cubrió los pasos 1 a 3. Esta Hoja de Ruta es el paso 4: Recomendar.',
  );
  const pasos6r: [string, string, string, boolean][] = [
    ['1', 'Revelar', 'Diagnóstico', true],
    ['2', 'Reconocer', 'Hallazgos', true],
    ['3', 'Riesgo', 'Impacto $', true],
    ['4', 'Recomendar', 'Plan SMART', false],
    ['5', 'Resolver', 'Implementar', false],
    ['6', 'Reportar', 'Resultados', false],
  ];
  const bx0 = 0.5;
  const bxW = 1.9;
  const bxGap = 0.12;
  const bxY = 2.7;
  s2.addText('EL INFORME GRATIS · ya entregado', {
    x: bx0,
    y: 2.15,
    w: bxW * 3 + bxGap * 2,
    h: 0.3,
    fontSize: 9,
    bold: true,
    color: cMint,
  });
  s2.addText('EL PLAN Y SU SEGUIMIENTO · esta Hoja de Ruta y la Carta Gantt', {
    x: bx0 + (bxW + bxGap) * 3,
    y: 2.15,
    w: bxW * 3 + bxGap * 2,
    h: 0.3,
    fontSize: 9,
    bold: true,
    color: cNavy,
  });
  pasos6r.forEach(([n, tit, sub, esInforme], i) => {
    const x = bx0 + i * (bxW + bxGap);
    if (i === 3) {
      s2.addText('ESTÁS AQUÍ ↓', {
        x,
        y: 2.42,
        w: bxW,
        h: 0.25,
        fontSize: 9,
        bold: true,
        color: cGreen,
        align: 'center',
      });
    }
    s2.addText(
      [
        { text: `${n}\n`, options: { fontSize: 20, bold: true } },
        { text: `${tit}\n`, options: { fontSize: 12, bold: true } },
        { text: sub, options: { fontSize: 9 } },
      ],
      {
        x,
        y: bxY,
        w: bxW,
        h: 1.5,
        align: 'center',
        valign: 'middle',
        color: esInforme ? cNavy : W,
        fill: { color: esInforme ? 'D6F3E6' : cNavy },
        line: { color: esInforme ? cMint : cNavy, width: 1 },
      },
    );
  });
  s2.addText(
    'Los pasos 5 (Resolver) y 6 (Reportar) se ejecutan con la Carta Gantt y el acompañamiento. Esta Hoja de Ruta define el QUÉ; la Carta Gantt, el paso a paso del CÓMO.',
    {
      x: 0.5,
      y: 4.5,
      w: 12.3,
      h: 0.6,
      fontSize: 10,
      italic: true,
      color: cGray,
    },
  );
  pie(s2, 2);

  // ── Slide 3: mapa de calor ────────────────────────────────────────────────
  const s3 = pptx.addSlide();
  encabezado(
    s3,
    'Dónde estás hoy · mapa de calor',
    'Las 8 dimensiones distribuidas por nivel de madurez, de crítico (rojo) a óptimo (verde).',
  );
  const buckets: {
    label: string;
    rango: string;
    head: string;
    chip: string;
  }[] = [
    { label: 'Crítico', rango: '< 40%', head: cRed, chip: 'F8DAD7' },
    { label: 'Básico', rango: '40–54%', head: 'C2410C', chip: 'FCE4D6' },
    { label: 'Intermedio', rango: '55–69%', head: cAmber, chip: 'FBEFD6' },
    { label: 'Avanzado', rango: '70–84%', head: cGreen, chip: 'D6F3E6' },
    { label: 'Óptimo', rango: '85%+', head: '065F46', chip: 'C6EFDF' },
  ];
  const bucketIdx = (p: number) =>
    p < 40 ? 0 : p < 55 ? 1 : p < 70 ? 2 : p < 85 ? 3 : 4;
  const colW = 2.4;
  const colGap = 0.07;
  const colX = (i: number) => 0.55 + i * (colW + colGap);
  buckets.forEach((b, i) => {
    s3.addText(
      [
        { text: `${b.label}\n`, options: { fontSize: 12, bold: true } },
        { text: b.rango, options: { fontSize: 9 } },
      ],
      {
        x: colX(i),
        y: 1.55,
        w: colW,
        h: 0.65,
        align: 'center',
        valign: 'middle',
        color: W,
        fill: { color: b.head },
      },
    );
  });
  const stackY = [2.35, 2.35, 2.35, 2.35, 2.35];
  for (const s of datos.semaforo) {
    const idx = bucketIdx(s.porcentaje);
    s3.addText(
      [
        { text: `${s.dimension}\n`, options: { fontSize: 8, bold: true } },
        {
          text: `${s.porcentaje.toFixed(0)}%`,
          options: { fontSize: 12, bold: true },
        },
      ],
      {
        x: colX(idx),
        y: stackY[idx],
        w: colW,
        h: 0.75,
        align: 'center',
        valign: 'middle',
        color: cNavy,
        fill: { color: buckets[idx].chip },
        line: { color: cLine, width: 0.5 },
      },
    );
    stackY[idx] += 0.85;
  }
  pie(s3, 3);

  // ── Slide 4: cómo leemos cada acción · SMART ──────────────────────────────
  const s4 = pptx.addSlide();
  encabezado(
    s4,
    'Cómo leemos cada acción · SMART',
    `Cada brecha de ${empresa.razonSocial} se plantea como un objetivo SMART —concreto y medible, no teórico.`,
  );
  const ej = contenido.accionesPrioritarias[0];
  s4.addText(
    `Ejemplo real (${empresa.razonSocial})${ej ? ` · ${ej.accion}` : ''}:`,
    {
      x: 0.5,
      y: 1.5,
      w: 12.3,
      h: 0.35,
      fontSize: 12,
      bold: true,
      color: cNavy,
    },
  );
  const smart: [string, string, string][] = [
    ['S', 'Específico', ej?.especifico ?? 'Qué exactamente'],
    ['M', 'Medible', ej?.indicador ?? 'Cómo se mide'],
    ['A', 'Alcanzable', ej?.alcanzable ?? 'Con qué recurso realista'],
    ['R', 'Relevante', ej?.relevante ?? 'Por qué importa'],
    ['T', 'Temporal', ej?.plazo ?? 'Plazo'],
  ];
  const scolW = 2.4;
  const scolX = (i: number) => 0.55 + i * (scolW + 0.07);
  smart.forEach(([letra, label, texto], i) => {
    s4.addText(letra, {
      x: scolX(i),
      y: 2.1,
      w: scolW,
      h: 0.9,
      align: 'center',
      valign: 'middle',
      fontSize: 34,
      bold: true,
      color: W,
      fill: { color: cNavy },
    });
    s4.addText(
      [
        {
          text: `${label}\n`,
          options: { fontSize: 12, bold: true, color: cGreen },
        },
        { text: texto, options: { fontSize: 10, color: '262B33' } },
      ],
      {
        x: scolX(i),
        y: 3.05,
        w: scolW,
        h: 2,
        align: 'center',
        valign: 'top',
        fill: { color: 'F2F5F9' },
      },
    );
  });
  pie(s4, 4);

  // ── Slide 5: vista macro · etapas en el tiempo ────────────────────────────
  const s5 = pptx.addSlide();
  encabezado(
    s5,
    'Vista macro · las etapas en el tiempo',
    'El orden importa: primero el riesgo legal, luego los fundamentos, después medir y consolidar.',
  );
  const macro: [string, string, string][] = [
    ['Mes 1', 'Cumplimiento legal', cRed],
    ['Mes 1–3', 'La casa ordenada', cAmber],
    ['Mes 3–4', 'Medición · KPIs', cAmber],
    ['Mes 4+', 'Recomendables', cGreen],
    ['1–2 años', 'Estratégico', cGreen],
  ];
  macro.forEach(([horizonte, foco, color], i) => {
    const x = scolX(i);
    s5.addText(horizonte, {
      x,
      y: 2.4,
      w: scolW,
      h: 0.5,
      align: 'center',
      valign: 'middle',
      fontSize: 13,
      bold: true,
      color: W,
      fill: { color },
    });
    s5.addText(foco, {
      x,
      y: 2.9,
      w: scolW,
      h: 1,
      align: 'center',
      valign: 'top',
      fontSize: 11,
      color: cNavy,
      fill: { color: 'F2F5F9' },
    });
  });
  s5.addText(
    'Esta Hoja de Ruta detalla lo prioritario (Mes 1 a 12) en formato SMART. El paso a paso ejecutable de cada acción vive en la Carta Gantt.',
    {
      x: 0.5,
      y: 4.6,
      w: 12.3,
      h: 0.6,
      fontSize: 10,
      italic: true,
      color: cGray,
    },
  );
  pie(s5, 5);

  // ── Slide 6: plan SMART · prioritario ─────────────────────────────────────
  const s6 = pptx.addSlide();
  encabezado(
    s6,
    'Plan SMART · lo prioritario para su tamaño',
    'Las acciones en filas; el SMART en columnas. Agrupadas por prioridad.',
  );
  const hCell = (t: string): PptxGenJS.TableCell => ({
    text: t,
    options: { bold: true, color: W, fill: { color: cNavy }, valign: 'middle' },
  });
  const grupoCell = (t: string): PptxGenJS.TableRow => [
    {
      text: t,
      options: { colspan: 6, bold: true, color: W, fill: { color: '1F3A5F' } },
    },
  ];
  const rowsPrior: PptxGenJS.TableRow[] = [
    [
      hCell('Acción'),
      hCell('Específico'),
      hCell('Indicador (M)'),
      hCell('Alcanzable'),
      hCell('Relevante'),
      hCell('Plazo · resp.'),
    ],
  ];
  for (const g of GRUPOS_SMART) {
    const acs = contenido.accionesPrioritarias.filter((a) => a.grupo === g.key);
    if (acs.length === 0) continue;
    rowsPrior.push(grupoCell(g.label));
    for (const a of acs) {
      rowsPrior.push([
        { text: a.accion, options: { bold: true, color: cNavy } },
        { text: a.especifico },
        { text: a.indicador },
        { text: a.alcanzable },
        { text: a.relevante },
        { text: `${a.plazo}\n${a.responsable}`, options: { color: cGray } },
      ]);
    }
  }
  s6.addTable(rowsPrior, {
    x: 0.5,
    y: 1.45,
    w: 12.33,
    colW: [2.2, 2.5, 2.1, 1.9, 1.9, 1.73],
    fontSize: 8,
    valign: 'top',
    border: { type: 'solid', color: cLine, pt: 0.5 },
    autoPage: false,
  });
  pie(s6, 6);

  // ── Slide 7: plan SMART · recomendable / condicional ──────────────────────
  const s7 = pptx.addSlide();
  encabezado(
    s7,
    'Plan SMART · recomendable a futuro',
    'Para su tamaño no son urgentes: se incorporan cuando el crecimiento lo justifique.',
  );
  const rowsRec: PptxGenJS.TableRow[] = [
    [
      hCell('Acción'),
      hCell('Específico'),
      hCell('Indicador (M)'),
      hCell('Alcanzable'),
      hCell('Relevante'),
      hCell('Cuándo'),
    ],
  ];
  if (contenido.accionesRecomendables.length > 0) {
    rowsRec.push(grupoCell('RECOMENDABLE · sugerencias (según crezca)'));
    for (const a of contenido.accionesRecomendables) {
      rowsRec.push([
        { text: a.accion, options: { bold: true, color: cNavy } },
        { text: a.especifico },
        { text: a.indicador },
        { text: a.alcanzable },
        { text: a.relevante },
        { text: a.cuando, options: { color: cGray } },
      ]);
    }
  }
  if (contenido.accionesCondicionales.length > 0) {
    rowsRec.push(grupoCell('CONDICIONAL · solo si aplica'));
    for (const c of contenido.accionesCondicionales) {
      rowsRec.push([
        { text: c.accion, options: { bold: true, color: cNavy } },
        { text: c.aplicaSi, options: { colspan: 5, color: cGray } },
      ]);
    }
  }
  s7.addTable(rowsRec, {
    x: 0.5,
    y: 1.45,
    w: 12.33,
    colW: [2.2, 2.5, 2.1, 1.9, 1.9, 1.73],
    fontSize: 8,
    valign: 'top',
    border: { type: 'solid', color: cLine, pt: 0.5 },
    autoPage: false,
  });
  pie(s7, 7);

  // ── Slide 8: cierre ───────────────────────────────────────────────────────
  const s8 = pptx.addSlide();
  s8.background = { color: cNavy };
  s8.addText('¿Cómo lo llevamos a cabo?', {
    x: 0.7,
    y: 2.4,
    w: 11.9,
    h: 0.7,
    fontSize: 28,
    bold: true,
    color: cMint,
  });
  s8.addText(contenido.cierre, {
    x: 0.7,
    y: 3.3,
    w: 11.9,
    h: 2,
    fontSize: 14,
    color: W,
  });
  s8.addText(CONTACTO_PPTHR, {
    x: 0.7,
    y: 6.7,
    w: 11.9,
    h: 0.4,
    fontSize: 10,
    color: 'A9B6C4',
  });

  const buffer = (await pptx.write({ outputType: 'nodebuffer' })) as Buffer;
  return buffer;
}
