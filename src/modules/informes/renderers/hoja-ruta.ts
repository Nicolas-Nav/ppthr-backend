import PptxGenJS from 'pptxgenjs';
import JSZip from 'jszip';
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

  // ── Paleta (colores de marca) ──────────────────────────────────────────────
  const cNavy = NAVY.replace('#', ''); // 13243F
  const cMint = MINT.replace('#', ''); // 00C896
  const cGreen = GREEN.replace('#', ''); // 0B7A5E
  const cRed = RED.replace('#', ''); // B0322B
  const cAmber = AMBER.replace('#', ''); // 9C6A12
  const cGray = GRAY.replace('#', ''); // 5B6B85
  const cLine = 'D9DEE6';
  const cIce = 'F2F5F9';
  const cInk = '1B2739';
  const cNavy2 = '1F3A5F'; // navy más claro para acentos sobre navy
  const cNavySoft = '8FA0B8'; // texto tenue sobre navy
  const W = 'FFFFFF';
  const MX = 0.6; // margen lateral común
  const CW = 13.33 - MX * 2; // ancho útil

  const RR = pptx.ShapeType.roundRect;
  const RECT = pptx.ShapeType.rect;
  const ELL = pptx.ShapeType.ellipse;
  // Nota: NO usamos sombras (`<a:outerShdw>`). pptxgenjs las genera con un XML
  // que algunas versiones de PowerPoint rechazan ("reparar la presentación"),
  // aunque Google Slides/otras lo toleran. La profundidad se logra con bordes.

  // Barra/acento sólido (sin borde).
  const rule = (
    s: PptxGenJS.Slide,
    x: number,
    y: number,
    w: number,
    color = cMint,
    h = 0.05,
  ) => s.addShape(RECT, { x, y, w, h, fill: { color }, line: { width: 0 } });

  // Tarjeta redondeada (con opciones de relleno, borde y sombra).
  const card = (
    s: PptxGenJS.Slide,
    x: number,
    y: number,
    w: number,
    h: number,
    o: {
      fill?: string;
      line?: { color: string; width: number } | null;
      r?: number;
    } = {},
  ) =>
    s.addShape(RR, {
      x,
      y,
      w,
      h,
      rectRadius: o.r ?? 0.1,
      fill: { color: o.fill ?? W },
      line:
        o.line === null ? { width: 0 } : (o.line ?? { color: cLine, width: 1 }),
    });

  // Insignia circular con un texto corto (número o letra) al centro.
  const badge = (
    s: PptxGenJS.Slide,
    x: number,
    y: number,
    d: number,
    txt: string,
    fill = cNavy,
    col = W,
  ) => {
    s.addShape(ELL, {
      x,
      y,
      w: d,
      h: d,
      fill: { color: fill },
      line: { width: 0 },
    });
    s.addText(txt, {
      x,
      y,
      w: d,
      h: d,
      align: 'center',
      valign: 'middle',
      fontSize: Math.round(d * 24),
      bold: true,
      color: col,
    });
  };

  function pie(slide: PptxGenJS.Slide, numero: number) {
    rule(slide, MX, 7.0, CW, cLine, 0.012);
    slide.addText(
      `${empresa.razonSocial}  ·  Hoja de Ruta  ·  PPT HR Solutions`,
      {
        x: MX,
        y: 7.08,
        w: 10,
        h: 0.3,
        fontSize: 8,
        color: cGray,
      },
    );
    slide.addText(String(numero).padStart(2, '0'), {
      x: 12.23,
      y: 7.08,
      w: 0.5,
      h: 0.3,
      fontSize: 8,
      bold: true,
      color: cGreen,
      align: 'right',
    });
  }

  function encabezado(slide: PptxGenJS.Slide, titulo: string, sub: string) {
    slide.addText(titulo, {
      x: MX,
      y: 0.36,
      w: CW,
      h: 0.5,
      fontSize: 24,
      bold: true,
      color: cNavy,
    });
    rule(slide, MX + 0.02, 0.94, 1.05, cMint, 0.055);
    slide.addText(sub, {
      x: MX,
      y: 1.06,
      w: CW,
      h: 0.45,
      fontSize: 12,
      color: cGray,
    });
  }

  // ── Slide 1: portada ──────────────────────────────────────────────────────
  const s1 = pptx.addSlide();
  s1.background = { color: cNavy };
  // Deco: aro tenue arriba-derecha + espina mint a la izquierda.
  s1.addShape(ELL, {
    x: 9.4,
    y: -1.9,
    w: 5.4,
    h: 5.4,
    fill: { color: cNavy2 },
    line: { width: 0 },
  });
  s1.addShape(ELL, {
    x: 10.6,
    y: -0.7,
    w: 3,
    h: 3,
    fill: { color: cNavy },
    line: { width: 0 },
  });
  rule(s1, 0, 0, 0.16, cMint, 7.5);
  s1.addText('PPT HR SOLUTIONS  ·  PLAN DE ACCIÓN', {
    x: 0.78,
    y: 1.5,
    w: 11,
    h: 0.3,
    fontSize: 11,
    bold: true,
    color: cMint,
    charSpacing: 2,
  });
  s1.addText('HOJA DE RUTA', {
    x: 0.74,
    y: 2.12,
    w: 11.9,
    h: 1.0,
    fontSize: 48,
    bold: true,
    color: W,
    charSpacing: 1,
  });
  rule(s1, 0.78, 3.28, 2.4, cMint, 0.06);
  s1.addText('Plan de acción · de las brechas a resultados medibles', {
    x: 0.78,
    y: 3.5,
    w: 11.5,
    h: 0.5,
    fontSize: 16,
    color: 'C3D0E8',
  });
  s1.addText('PREPARADO PARA', {
    x: 0.78,
    y: 4.52,
    w: 11,
    h: 0.28,
    fontSize: 10,
    bold: true,
    color: cNavySoft,
    charSpacing: 1.5,
  });
  s1.addText(contenido.portada.empresa || empresa.razonSocial, {
    x: 0.78,
    y: 4.8,
    w: 11.5,
    h: 0.6,
    fontSize: 26,
    bold: true,
    color: W,
  });
  s1.addText(
    `${empresa.tamano} · ${empresa.sector} · ${contenido.portada.fecha}`,
    {
      x: 0.78,
      y: 5.44,
      w: 11.5,
      h: 0.35,
      fontSize: 12,
      color: 'A9B6C4',
    },
  );
  // Pill de nivel de madurez.
  card(s1, 0.78, 5.95, 6.4, 0.52, {
    fill: cNavy2,
    r: 0.26,
    line: { color: cMint, width: 1 },
  });
  s1.addText(
    [
      { text: 'Nivel de madurez global   ', options: { color: cNavySoft } },
      {
        text: contenido.portada.nivelMadurezGlobal,
        options: { color: cMint, bold: true },
      },
    ],
    { x: 1.0, y: 5.95, w: 6.1, h: 0.52, fontSize: 12, valign: 'middle' },
  );
  rule(s1, 0.78, 6.78, 11.8, '2A3F5F', 0.012);
  s1.addText(CONTACTO_PPTHR, {
    x: 0.78,
    y: 6.88,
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
  const bx0 = MX;
  const bxW = 1.94;
  const bxGap = 0.088;
  const bxY = 2.85;
  const bxH = 1.62;
  s2.addText('EL INFORME GRATIS · ya entregado', {
    x: bx0,
    y: 2.2,
    w: bxW * 3 + bxGap * 2,
    h: 0.3,
    fontSize: 9.5,
    bold: true,
    color: cGreen,
    charSpacing: 0.5,
  });
  s2.addText('EL PLAN Y SU SEGUIMIENTO · esta Hoja de Ruta y la Carta Gantt', {
    x: bx0 + (bxW + bxGap) * 3,
    y: 2.2,
    w: bxW * 3 + bxGap * 2,
    h: 0.3,
    fontSize: 9.5,
    bold: true,
    color: cNavy,
    charSpacing: 0.5,
  });
  pasos6r.forEach(([nStr, tit, sub, esInforme], i) => {
    const x = bx0 + i * (bxW + bxGap);
    if (i === 3) {
      s2.addText('ESTÁS AQUÍ ↓', {
        x,
        y: 2.5,
        w: bxW,
        h: 0.28,
        fontSize: 9,
        bold: true,
        color: cGreen,
        align: 'center',
      });
    }
    const fill = esInforme ? 'D6F3E6' : cNavy;
    const txtCol = esInforme ? cNavy : W;
    card(s2, x, bxY, bxW, bxH, {
      fill,
      r: 0.12,
      line:
        i === 3
          ? { color: cMint, width: 2.25 }
          : { color: esInforme ? 'BEE7D4' : cNavy, width: 1 },
    });
    badge(
      s2,
      x + (bxW - 0.52) / 2,
      bxY + 0.2,
      0.52,
      nStr,
      esInforme ? cGreen : cMint,
      esInforme ? W : cNavy,
    );
    s2.addText(
      [
        { text: `${tit}\n`, options: { fontSize: 12.5, bold: true } },
        {
          text: sub,
          options: { fontSize: 9.5, color: esInforme ? cGray : 'C3D0E8' },
        },
      ],
      {
        x,
        y: bxY + 0.82,
        w: bxW,
        h: 0.7,
        align: 'center',
        valign: 'top',
        color: txtCol,
      },
    );
  });
  card(s2, MX, 4.85, CW, 0.72, { fill: cIce, line: null, r: 0.1 });
  s2.addText(
    'Los pasos 5 (Resolver) y 6 (Reportar) se ejecutan con la Carta Gantt y el acompañamiento. Esta Hoja de Ruta define el QUÉ; la Carta Gantt, el paso a paso del CÓMO.',
    {
      x: MX + 0.25,
      y: 4.85,
      w: CW - 0.5,
      h: 0.72,
      fontSize: 10.5,
      italic: true,
      color: cGray,
      valign: 'middle',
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
  const colGap = 0.12;
  const colW = (CW - colGap * 4) / 5;
  const colX = (i: number) => MX + i * (colW + colGap);
  buckets.forEach((b, i) => {
    card(s3, colX(i), 1.6, colW, 0.7, { fill: b.head, line: null, r: 0.09 });
    s3.addText(
      [
        { text: `${b.label}\n`, options: { fontSize: 12, bold: true } },
        { text: b.rango, options: { fontSize: 9, color: 'F2F5F9' } },
      ],
      {
        x: colX(i),
        y: 1.6,
        w: colW,
        h: 0.7,
        align: 'center',
        valign: 'middle',
        color: W,
      },
    );
  });
  const stackY = [2.45, 2.45, 2.45, 2.45, 2.45];
  for (const s of datos.semaforo) {
    const idx = bucketIdx(s.porcentaje);
    card(s3, colX(idx), stackY[idx], colW, 0.78, {
      fill: buckets[idx].chip,
      line: { color: cLine, width: 0.75 },
      r: 0.08,
    });
    s3.addText(
      [
        { text: `${s.dimension}\n`, options: { fontSize: 8, bold: true } },
        {
          text: `${Math.round(s.porcentaje)}%`,
          options: { fontSize: 13, bold: true },
        },
      ],
      {
        x: colX(idx) + 0.06,
        y: stackY[idx],
        w: colW - 0.12,
        h: 0.78,
        align: 'center',
        valign: 'middle',
        color: cNavy,
      },
    );
    stackY[idx] += 0.88;
  }
  pie(s3, 3);

  // ── Slide 4: cómo leemos cada acción · SMART ──────────────────────────────
  const s4 = pptx.addSlide();
  encabezado(
    s4,
    'Cómo leemos cada acción · SMART',
    `Cada brecha de ${empresa.razonSocial} se plantea como un objetivo SMART: concreto y medible, no teórico.`,
  );
  const ej = contenido.accionesPrioritarias[0];
  card(s4, MX, 1.56, CW, 0.5, { fill: 'EAF7F1', line: null, r: 0.1 });
  s4.addText(
    [
      {
        text: 'EJEMPLO REAL  ',
        options: { color: cGreen, bold: true, charSpacing: 1 },
      },
      {
        text: `${empresa.razonSocial}${ej ? ` · ${ej.accion}` : ''}`,
        options: { color: cNavy, bold: true },
      },
    ],
    {
      x: MX + 0.25,
      y: 1.56,
      w: CW - 0.5,
      h: 0.5,
      fontSize: 11.5,
      valign: 'middle',
    },
  );
  const smart: [string, string, string][] = [
    ['S', 'Específico', ej?.especifico ?? 'Qué exactamente'],
    ['M', 'Medible', ej?.indicador ?? 'Cómo se mide'],
    ['A', 'Alcanzable', ej?.alcanzable ?? 'Con qué recurso realista'],
    ['R', 'Relevante', ej?.relevante ?? 'Por qué importa'],
    ['T', 'Temporal', ej?.plazo ?? 'Plazo'],
  ];
  const scolGap = 0.16;
  const scolW = (CW - scolGap * 4) / 5;
  const scolX = (i: number) => MX + i * (scolW + scolGap);
  smart.forEach(([letra, label, texto], i) => {
    const x = scolX(i);
    card(s4, x, 2.35, scolW, 2.75, {
      fill: W,
      line: { color: cLine, width: 1 },
      r: 0.1,
    });
    // franja superior de acento
    rule(s4, x, 2.35, scolW, cMint, 0.09);
    badge(s4, x + (scolW - 0.86) / 2, 2.58, 0.86, letra, cNavy, W);
    s4.addText(label, {
      x,
      y: 3.55,
      w: scolW,
      h: 0.32,
      align: 'center',
      fontSize: 12.5,
      bold: true,
      color: cGreen,
    });
    s4.addText(texto, {
      x: x + 0.12,
      y: 3.9,
      w: scolW - 0.24,
      h: 1.05,
      align: 'center',
      valign: 'top',
      fontSize: 9.5,
      color: cInk,
    });
  });
  pie(s4, 4);

  // ── Slide 5: vista macro · etapas en el tiempo ────────────────────────────
  const s5 = pptx.addSlide();
  encabezado(
    s5,
    'Vista macro · las etapas en el tiempo',
    'El orden importa: primero el riesgo legal, luego los fundamentos, después medir y consolidar.',
  );
  const macro: [string, string, string, string][] = [
    ['Mes 1', 'Cumplimiento legal', cRed, 'F8DAD7'],
    ['Mes 1–3', 'La casa ordenada', cAmber, 'FBEFD6'],
    ['Mes 3–4', 'Medición · KPIs', cAmber, 'FBEFD6'],
    ['Mes 4+', 'Recomendables', cGreen, 'D6F3E6'],
    ['1–2 años', 'Estratégico', '065F46', 'C6EFDF'],
  ];
  // Línea guía del tiempo detrás de las etapas.
  rule(s5, MX + 0.2, 2.62, CW - 0.4, cLine, 0.03);
  macro.forEach(([horizonte, foco, color, chip], i) => {
    const x = scolX(i);
    // Punto en la línea de tiempo.
    s5.addShape(ELL, {
      x: x + scolW / 2 - 0.09,
      y: 2.53,
      w: 0.18,
      h: 0.18,
      fill: { color },
      line: { color: W, width: 1.5 },
    });
    card(s5, x, 2.95, scolW, 0.55, { fill: color, line: null, r: 0.1 });
    s5.addText(horizonte, {
      x,
      y: 2.95,
      w: scolW,
      h: 0.55,
      align: 'center',
      valign: 'middle',
      fontSize: 13,
      bold: true,
      color: W,
    });
    card(s5, x, 3.6, scolW, 1.1, { fill: chip, line: null, r: 0.1 });
    s5.addText(foco, {
      x: x + 0.1,
      y: 3.6,
      w: scolW - 0.2,
      h: 1.1,
      align: 'center',
      valign: 'middle',
      fontSize: 11.5,
      bold: true,
      color: cNavy,
    });
  });
  card(s5, MX, 5.05, CW, 0.72, { fill: cIce, line: null, r: 0.1 });
  s5.addText(
    'Esta Hoja de Ruta detalla lo prioritario (Mes 1 a 12) en formato SMART. El paso a paso ejecutable de cada acción vive en la Carta Gantt.',
    {
      x: MX + 0.25,
      y: 5.05,
      w: CW - 0.5,
      h: 0.72,
      fontSize: 10.5,
      italic: true,
      color: cGray,
      valign: 'middle',
    },
  );
  pie(s5, 5);

  // ── Tabla SMART (compartida por slides 6 y 7) ─────────────────────────────
  const hCell = (t: string): PptxGenJS.TableCell => ({
    text: t,
    options: {
      bold: true,
      color: W,
      fill: { color: cNavy },
      valign: 'middle',
      align: 'left',
    },
  });
  const grupoCell = (t: string): PptxGenJS.TableRow => [
    {
      text: t.toUpperCase(),
      options: {
        colspan: 6,
        bold: true,
        color: cMint,
        fill: { color: cNavy2 },
      },
    },
  ];
  const tablaOpts: PptxGenJS.TableProps = {
    x: MX,
    y: 1.5,
    w: CW,
    colW: [2.2, 2.5, 2.08, 1.87, 1.87, 1.61],
    fontSize: 8,
    valign: 'top',
    margin: [3, 4, 3, 4],
    border: { type: 'solid', color: cLine, pt: 0.5 },
    autoPage: false,
  };
  // Fila de datos con zebra (fondo alterno) para legibilidad.
  const filaDatos = (
    celdas: PptxGenJS.TableCell[],
    impar: boolean,
  ): PptxGenJS.TableRow =>
    celdas.map((c) => ({
      ...c,
      options: {
        ...(c.options ?? {}),
        fill: c.options?.fill ?? { color: impar ? cIce : W },
      },
    }));

  // ── Slide 6: plan SMART · prioritario ─────────────────────────────────────
  const s6 = pptx.addSlide();
  encabezado(
    s6,
    'Plan SMART · lo prioritario para su tamaño',
    'Las acciones en filas; el SMART en columnas. Agrupadas por prioridad.',
  );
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
    acs.forEach((a, k) =>
      rowsPrior.push(
        filaDatos(
          [
            { text: a.accion, options: { bold: true, color: cNavy } },
            { text: a.especifico },
            { text: a.indicador },
            { text: a.alcanzable },
            { text: a.relevante },
            { text: `${a.plazo}\n${a.responsable}`, options: { color: cGray } },
          ],
          k % 2 === 1,
        ),
      ),
    );
  }
  // El footer y el encabezado se dibujan ANTES de la tabla: pptxgenjs le asigna
  // a la tabla un id de shape adelantado y, si se agregan shapes después, se
  // duplica el id → PowerPoint pide "reparar". Con la tabla al final no colisiona.
  pie(s6, 6);
  s6.addTable(rowsPrior, tablaOpts);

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
    rowsRec.push(grupoCell('Recomendable · sugerencias (según crezca)'));
    contenido.accionesRecomendables.forEach((a, k) =>
      rowsRec.push(
        filaDatos(
          [
            { text: a.accion, options: { bold: true, color: cNavy } },
            { text: a.especifico },
            { text: a.indicador },
            { text: a.alcanzable },
            { text: a.relevante },
            { text: a.cuando, options: { color: cGray } },
          ],
          k % 2 === 1,
        ),
      ),
    );
  }
  if (contenido.accionesCondicionales.length > 0) {
    rowsRec.push(grupoCell('Condicional · solo si aplica'));
    contenido.accionesCondicionales.forEach((c, k) =>
      rowsRec.push(
        filaDatos(
          [
            { text: c.accion, options: { bold: true, color: cNavy } },
            { text: c.aplicaSi, options: { colspan: 5, color: cGray } },
          ],
          k % 2 === 1,
        ),
      ),
    );
  }
  pie(s7, 7);
  s7.addTable(rowsRec, tablaOpts);

  // ── Slide 8: cierre ───────────────────────────────────────────────────────
  const s8 = pptx.addSlide();
  s8.background = { color: cNavy };
  s8.addShape(ELL, {
    x: 9.4,
    y: 3.9,
    w: 5.6,
    h: 5.6,
    fill: { color: cNavy2 },
    line: { width: 0 },
  });
  rule(s8, 0, 0, 0.16, cMint, 7.5);
  s8.addText('PASO 4 · RECOMENDAR', {
    x: 0.78,
    y: 2.0,
    w: 11,
    h: 0.3,
    fontSize: 11,
    bold: true,
    color: cMint,
    charSpacing: 2,
  });
  s8.addText('¿Cómo lo llevamos a cabo?', {
    x: 0.76,
    y: 2.42,
    w: 11.9,
    h: 0.8,
    fontSize: 30,
    bold: true,
    color: W,
  });
  rule(s8, 0.78, 3.36, 2.4, cMint, 0.06);
  s8.addText(contenido.cierre, {
    x: 0.78,
    y: 3.6,
    w: 10.6,
    h: 2.4,
    fontSize: 14,
    color: 'D8E1EF',
    lineSpacingMultiple: 1.25,
  });
  rule(s8, 0.78, 6.78, 11.8, '2A3F5F', 0.012);
  s8.addText(CONTACTO_PPTHR, {
    x: 0.78,
    y: 6.88,
    w: 11.9,
    h: 0.4,
    fontSize: 10,
    color: 'A9B6C4',
  });

  const buffer = (await pptx.write({ outputType: 'nodebuffer' })) as Buffer;

  // pptxgenjs a veces asigna el mismo id de shape a la tabla y a otro elemento
  // del slide (bug dependiente de los datos): PowerPoint lo detecta como
  // contenido dañado y pide "reparar". Renumeramos los `cNvPr id` de cada slide
  // de forma secuencial para garantizar que sean únicos.
  const zip = await JSZip.loadAsync(buffer);
  const slides = Object.keys(zip.files).filter((f) =>
    /^ppt\/slides\/slide\d+\.xml$/.test(f),
  );
  for (const f of slides) {
    let contador = 1;
    const xml = (await zip.file(f)!.async('string')).replace(
      /(<p:cNvPr id=")\d+(")/g,
      (_m, a: string, b: string) => `${a}${contador++}${b}`,
    );
    zip.file(f, xml);
  }
  return await zip.generateAsync({ type: 'nodebuffer' });
}
