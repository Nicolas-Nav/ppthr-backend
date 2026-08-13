import PptxGenJS from 'pptxgenjs';
import JSZip from 'jszip';
import { type DatosDeterministas } from '../informes.datos';
import {
  assetPath,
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
  const cNavy2 = '1F3A5F'; // navy más claro para acentos sobre navy
  // Gris tenue de la versión aprobada por Patricio. No se toca GRAY de
  // shared.ts porque lo comparten el PDF Ejecutivo y el Gantt.
  const cMuted = '5A6472';
  const cInk2 = '262B33'; // texto de párrafo de la versión aprobada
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

  // Pie y encabezado siguen la versión que aprobó Patricio: sin las reglas
  // (la hairline sobre el pie y el subrayado mint bajo el título), con el
  // nombre de la empresa en negrita y el número de página sin cero delante.
  // La portada no lleva número; el resto se numera desde 1 con un contador,
  // porque la tabla del plan puede ocupar más de una lámina y los números
  // fijos dejaban de calzar.
  let nPagina = 0;
  function pie(slide: PptxGenJS.Slide) {
    const numero = ++nPagina;
    slide.addText(
      [
        { text: empresa.razonSocial, options: { bold: true, color: cNavy } },
        {
          text: '   ·   Hoja de Ruta   ·   PPT HR Solutions   ·   ppthr.cl',
          options: { color: cMuted },
        },
      ],
      { x: MX, y: 7.06, w: 10.5, h: 0.3, fontSize: 9 },
    );
    slide.addText(String(numero), {
      x: 12.0,
      y: 7.06,
      w: 0.73,
      h: 0.3,
      fontSize: 9,
      color: cMuted,
      align: 'right',
    });
  }

  function encabezado(slide: PptxGenJS.Slide, titulo: string, sub: string) {
    slide.addText(titulo, {
      x: MX,
      y: 0.5,
      w: CW,
      h: 0.6,
      fontSize: 30,
      bold: true,
      color: cNavy,
    });
    slide.addText(sub, {
      x: MX,
      y: 1.18,
      w: CW,
      h: 0.4,
      fontSize: 15,
      color: cMuted,
    });
  }

  // ── Slide 1: portada ──────────────────────────────────────────────────────
  // Portada blanca con el logotipo, tal como la dejó Patricio en la versión
  // que aprobó (Hoja_de_Ruta_Haulmer_v1). Antes era navy con aros decorativos
  // y una píldora de nivel de madurez; ese dato ahora vive en la bajada de la
  // slide 2, así que acá no se repite.
  const s1 = pptx.addSlide();
  s1.background = { color: W };
  s1.addImage({
    path: assetPath('logo.png'),
    x: 0.7,
    y: 0.6,
    w: 1.19,
    h: 0.62,
  });
  rule(s1, 0.72, 3.05, 1.6, cMint, 0.07);
  s1.addText('HOJA DE RUTA', {
    x: 0.66,
    y: 3.25,
    w: 12,
    h: 1,
    fontSize: 36,
    bold: true,
    color: cNavy,
  });
  s1.addText('Plan de acción · de las brechas a resultados medibles', {
    x: 0.7,
    y: 4.35,
    w: 12,
    h: 0.5,
    fontSize: 20,
    color: cMuted,
  });
  s1.addText(
    [
      { text: 'Preparado para  ', options: { color: cMuted } },
      {
        text: contenido.portada.empresa || empresa.razonSocial,
        options: { color: cNavy, bold: true },
      },
    ],
    { x: 0.7, y: 5.5, w: 12, h: 0.4, fontSize: 18 },
  );
  s1.addText(
    `${empresa.tamano} · ${datos.nTrabajadores} trabajadores · ${empresa.rubro}`,
    {
      x: 0.7,
      y: 5.95,
      w: 12,
      h: 0.35,
      fontSize: 13,
      color: cMuted,
    },
  );
  s1.addText(CONTACTO_PPTHR, {
    x: 0.7,
    y: 6.7,
    w: 12,
    h: 0.35,
    fontSize: 12,
    color: cMuted,
  });

  // ── Slide 2: método RADAR · dónde estamos ─────────────────────────────────
  // RADAR: Revelar, Analizar, Dimensionar, Accionar, Reportar (+ Acompañar).
  // Reemplaza al antiguo "método 6R"; el PDF del Informe Ejecutivo describe el
  // mismo método, así que los dos se cambiaron juntos para no contradecirse.
  const s2 = pptx.addSlide();
  encabezado(
    s2,
    'El método RADAR · dónde estamos',
    `El diagnóstico ya está hecho (${contenido.portada.nivelMadurezGlobal}). Aquí toca afinar y sostener, más que construir.`,
  );
  const pasosRadar: [string, string, string][] = [
    ['1', 'Revelar', 'Diagnóstico'],
    ['2', 'Analizar', 'Hallazgos'],
    ['3', 'Dimensionar', 'Estructura'],
    ['4', 'Accionar', 'Afinamientos'],
    ['5', 'Reportar', 'Hoja de ruta'],
    ['6', 'Acompañar', 'Con PPT HR'],
  ];
  const bx0 = 0.44;
  const bxW = 1.95;
  const bxPaso = 2.1; // separación entre tarjetas (0,15" de aire)
  const bxY = 2.45;
  const bxH = 1.5;
  s2.addText('EL DIAGNÓSTICO · ya entregado', {
    x: bx0,
    y: 1.95,
    w: 5.9,
    h: 0.3,
    fontSize: 11,
    bold: true,
    color: cGreen,
  });
  s2.addText('EL CAMINO CON PPT HR · afinar, cerrar y sostener', {
    x: 6.5,
    y: 1.95,
    w: 6.4,
    h: 0.3,
    fontSize: 11,
    bold: true,
    color: cNavy,
    align: 'right',
  });
  pasosRadar.forEach(([nStr, tit, sub], i) => {
    const x = bx0 + i * bxPaso;
    // 0-2 ya entregado (verde suave), 3 dónde estamos (mint), 4-5 por venir
    // (navy).
    const entregado = i < 3;
    const aqui = i === 3;
    card(s2, x, bxY, bxW, bxH, {
      fill: entregado ? 'E7F7F0' : aqui ? cMint : cNavy,
      r: 0.12,
      line: entregado ? { color: 'BFE6D6', width: 1 } : null,
    });
    s2.addText(nStr, {
      x,
      y: bxY + 0.12,
      w: bxW,
      h: 0.35,
      fontSize: 15,
      bold: true,
      color: entregado ? cGreen : aqui ? cNavy : cMint,
      align: 'center',
    });
    s2.addText(tit, {
      x,
      y: bxY + 0.5,
      w: bxW,
      h: 0.4,
      fontSize: 17,
      bold: true,
      color: entregado || aqui ? cNavy : W,
      align: 'center',
    });
    s2.addText(sub, {
      x,
      y: bxY + 0.95,
      w: bxW,
      h: 0.35,
      fontSize: 12,
      color: entregado ? cGreen : aqui ? '17284C' : 'C7D0DE',
      align: 'center',
    });
  });
  // Píldora "estás aquí" montada sobre el borde superior de la tarjeta 4.
  const xAqui = bx0 + 3 * bxPaso;
  card(s2, xAqui + (bxW - 1.1) / 2, 2.13, 1.1, 0.3, {
    fill: cNavy,
    r: 0.15,
    line: null,
  });
  s2.addText('ESTÁS AQUÍ', {
    x: xAqui + (bxW - 1.1) / 2,
    y: 2.13,
    w: 1.1,
    h: 0.3,
    fontSize: 9,
    bold: true,
    color: W,
    align: 'center',
    valign: 'middle',
  });
  s2.addText(
    'Las etapas Reportar y Acompañar se ejecutan con la Carta Gantt y el acompañamiento. Esta hoja de ruta deja definido el QUÉ; la Carta Gantt, el paso a paso del CÓMO.',
    {
      x: MX,
      y: 4.35,
      w: CW,
      h: 0.8,
      fontSize: 14,
      color: cInk2,
    },
  );
  pie(s2);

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
        {
          text: b.label,
          options: { fontSize: 12, bold: true, breakLine: true },
        },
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
  // El paso se calcula según la columna más cargada. Con paso fijo, una empresa
  // con las 8 dimensiones en el mismo tramo (pasa: Haulmer las tuvo todas en
  // "Óptimo") apilaba tarjetas hasta 9,5" y se salían de la diapositiva.
  const TOPE_Y = 6.95;
  const Y0 = 2.42;
  const porColumna = [0, 0, 0, 0, 0];
  for (const s of datos.semaforo) porColumna[bucketIdx(s.porcentaje)] += 1;
  const maxEnColumna = Math.max(1, ...porColumna);
  const paso = Math.min(0.88, (TOPE_Y - Y0) / maxEnColumna);
  const altoChip = paso - 0.1;
  const stackY = [Y0, Y0, Y0, Y0, Y0];
  for (const s of datos.semaforo) {
    const idx = bucketIdx(s.porcentaje);
    card(s3, colX(idx), stackY[idx], colW, altoChip, {
      fill: buckets[idx].chip,
      line: { color: cLine, width: 0.75 },
      r: 0.08,
    });
    // El porcentaje va arriba y el nombre debajo (pedido de Patricio): el dato
    // es lo que se busca al mirar el mapa, el nombre solo lo ubica.
    s3.addText(
      [
        {
          // breakLine y no "\n": con el salto embebido pptxgenjs deja los dos
          // trozos en el mismo párrafo, el align:center no los alinea igual y
          // salen escalonados en vez de centrados uno sobre otro.
          text: `${Math.round(s.porcentaje)}%`,
          options: {
            fontSize: 14,
            bold: true,
            color: buckets[idx].head,
            breakLine: true,
          },
        },
        { text: s.dimension, options: { fontSize: 9, color: cNavy } },
      ],
      {
        x: colX(idx) + 0.06,
        y: stackY[idx],
        w: colW - 0.12,
        h: altoChip,
        align: 'center',
        valign: 'middle',
        lineSpacingMultiple: 0.9,
      },
    );
    stackY[idx] += paso;
  }
  pie(s3);

  // ── Slide 4: cómo leemos cada acción · SMART ──────────────────────────────
  const s4 = pptx.addSlide();
  encabezado(
    s4,
    'Cómo leemos cada acción · SMART',
    `Cada brecha de ${empresa.razonSocial} se plantea como un objetivo SMART: concreto y medible, no teórico.`,
  );
  const ej = contenido.accionesPrioritarias[0];
  // El diagrama SMART es contenido fijo (idéntico para todo cliente), así que
  // va como imagen: es la que aprobó Patricio y evita redibujar a mano la curva
  // que une las cinco pelotas, que pptxgenjs no sabe trazar.
  // Tira de ejemplo con la primera acción prioritaria real de la empresa, sin
  // recortar: es texto que el cliente necesita leer. La tira crece según lo que
  // ocupe y la imagen se achica lo necesario para dejarle sitio — antes tenía
  // alto fijo de 0,62" y el texto se salía por abajo.
  const partesSmart: [string, string][] = [
    ['S', ej?.especifico ?? 'qué exactamente'],
    ['M', ej?.indicador ?? 'cómo se mide'],
    ['A', ej?.alcanzable ?? 'con qué recurso realista'],
    ['R', ej?.relevante ?? 'por qué importa'],
    ['T', ej?.plazo ?? 'plazo'],
  ];
  const encabezadoEjemplo = `Ejemplo (${empresa.razonSocial})${ej ? ` · ${ej.accion}` : ''}:   `;
  const largoEjemplo =
    encabezadoEjemplo.length +
    partesSmart.reduce((acc, [, t]) => acc + t.length + 5, 0);
  // ~180 caracteres por línea con 10,9" de ancho a 11 pt.
  const lineasEjemplo = Math.max(2, Math.ceil(largoEjemplo / 180));
  const altoTira = 0.22 + lineasEjemplo * 0.2;
  const yTira = 6.98 - altoTira;
  // La imagen ocupa lo que queda entre el encabezado y la tira, manteniendo su
  // proporción (1700x725) para que no se deforme.
  const altoImg = Math.min(4.18, yTira - 0.15 - 1.85);
  const anchoImg = altoImg * (1700 / 725);
  s4.addImage({
    path: assetPath('smart.png'),
    x: (13.33 - anchoImg) / 2,
    y: 1.85,
    w: anchoImg,
    h: altoImg,
  });
  card(s4, 0.9, yTira, 11.53, altoTira, {
    fill: 'E7F7F0',
    line: null,
    r: 0.1,
  });
  s4.addText(
    [
      {
        text: encabezadoEjemplo,
        options: { bold: true, color: cNavy },
      },
      ...partesSmart.flatMap(([letra, txt], i) => [
        { text: `${letra} `, options: { bold: true, color: cGreen } },
        {
          text: txt + (i < partesSmart.length - 1 ? ' · ' : ''),
          options: { color: cInk2 },
        },
      ]),
    ],
    {
      x: 1.2,
      y: yTira,
      w: 10.9,
      h: altoTira,
      fontSize: 11,
      valign: 'middle',
    },
  );
  pie(s4);

  // ── Slide 5: vista macro · etapas en el tiempo ────────────────────────────
  const s5 = pptx.addSlide();
  encabezado(
    s5,
    'Vista macro · las etapas en el tiempo',
    'El orden importa: primero el riesgo legal, luego los fundamentos, después medir y consolidar.',
  );
  // Rejilla de 5 columnas. Vivía en el bloque de la slide 4 (el SMART dibujado
  // a mano, que ahora es una imagen), pero la usa esta slide.
  const scolGap = 0.16;
  const scolW = (CW - scolGap * 4) / 5;
  const scolX = (i: number) => MX + i * (scolW + scolGap);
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
  pie(s5);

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
    // 1,7 y no 1,5: la bajada del encabezado nuevo baja hasta 1,58 y la tabla
    // se le montaba encima.
    y: 1.7,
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

  // ── Slide 6: plan SMART · prioritario (pagina si no cabe) ─────────────────
  // El número de acciones lo decide Claude y varía por empresa: con 9 ya se
  // salía de la lámina. `autoPage` de pptxgenjs no sirve acá porque reparte sin
  // repetir el encabezado ni respetar los separadores de grupo, así que las
  // filas se reparten a mano estimando su alto.
  const ALTO_DISPONIBLE = 5.15; // de y=1,7 (tablaOpts) hasta encima del pie
  const CHARS_POR_PULGADA = 11; // a 8 pt, medido sobre las columnas reales
  const anchoCols = tablaOpts.colW as number[];
  const altoFila = (textos: string[]) => {
    const lineas = Math.max(
      1,
      ...textos.map((t, i) =>
        Math.ceil((t?.length ?? 0) / (anchoCols[i] * CHARS_POR_PULGADA)),
      ),
    );
    return 0.1 + lineas * 0.125;
  };

  const cabecera: PptxGenJS.TableRow = [
    hCell('Acción'),
    hCell('Específico'),
    hCell('Indicador (M)'),
    hCell('Alcanzable'),
    hCell('Relevante'),
    hCell('Plazo · resp.'),
  ];
  // Se arma la lista completa marcando cuáles son separadores de grupo, para
  // no dejar un separador colgando como última fila de una lámina.
  const bloques: { fila: PptxGenJS.TableRow; alto: number; grupo: boolean }[] =
    [];
  for (const g of GRUPOS_SMART) {
    const acs = contenido.accionesPrioritarias.filter((a) => a.grupo === g.key);
    if (acs.length === 0) continue;
    bloques.push({ fila: grupoCell(g.label), alto: 0.24, grupo: true });
    acs.forEach((a, k) => {
      const textos = [
        a.accion,
        a.especifico,
        a.indicador,
        a.alcanzable,
        a.relevante,
        `${a.plazo} ${a.responsable}`,
      ];
      bloques.push({
        fila: filaDatos(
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
        alto: altoFila(textos),
        grupo: false,
      });
    });
  }

  const paginas: PptxGenJS.TableRow[][] = [];
  let actual: PptxGenJS.TableRow[] = [];
  let usado = 0;
  for (let i = 0; i < bloques.length; i++) {
    const b = bloques[i];
    // Un separador solo entra si además cabe la primera fila que lo sigue.
    const necesario = b.grupo ? b.alto + (bloques[i + 1]?.alto ?? 0) : b.alto;
    if (actual.length > 0 && usado + necesario > ALTO_DISPONIBLE) {
      paginas.push(actual);
      actual = [];
      usado = 0;
    }
    actual.push(b.fila);
    usado += b.alto;
  }
  if (actual.length > 0) paginas.push(actual);
  if (paginas.length === 0) paginas.push([]);

  paginas.forEach((filas, i) => {
    const sp = pptx.addSlide();
    encabezado(
      sp,
      `Plan SMART · lo prioritario para su tamaño${paginas.length > 1 ? ` (${i + 1}/${paginas.length})` : ''}`,
      i === 0
        ? 'Las acciones en filas; el SMART en columnas. Agrupadas por prioridad.'
        : 'Continuación del plan prioritario.',
    );
    // El pie y el encabezado se dibujan ANTES de la tabla: pptxgenjs le asigna
    // a la tabla un id de shape adelantado y, si se agregan shapes después, se
    // duplica el id → PowerPoint pide "reparar".
    pie(sp);
    sp.addTable([cabecera, ...filas], tablaOpts);
  });

  // ── Slide 7: el estándar PPT HR · los tres entregables ────────────────────
  // Reemplaza al antiguo "Plan SMART · recomendable a futuro" (las acciones
  // recomendables y condicionales ya salen en la slide 6).
  //
  // El bloque final NO está escrito para una empresa en particular: en la
  // versión que aprobó Patricio decía "empresa de excelencia" y "del excelente
  // al impecable", cierto para Haulmer (Nivel 5, 90%) pero falso —y de mal
  // gusto— para una empresa con brechas críticas. Se arma según el nivel real.
  const s7 = pptx.addSlide();
  const alto = datos.madurezGlobalPct >= 70;
  encabezado(
    s7,
    'El estándar PPT HR · los tres entregables',
    alto
      ? `Esto es lo que entregamos en cada diagnóstico. Para ${empresa.razonSocial}, el aporte de una mirada externa está en afinar y cerrar lo legal.`
      : `Esto es lo que entregamos en cada diagnóstico. Para ${empresa.razonSocial}, el aporte está en ordenar lo urgente y construir los fundamentos.`,
  );
  const rowsEnt: PptxGenJS.TableRow[] = [
    [
      hCell('Entregable'),
      hCell('Qué es'),
      hCell('Qué incluye'),
      hCell('Formato'),
      hCell('Para qué sirve'),
      hCell('Ideal para'),
    ],
    grupoCell('LOS TRES ENTREGABLES (+ acompañamiento opcional)'),
  ];
  const entregables: [string, string, string, string, string, string][] = [
    [
      'Informe Ejecutivo',
      'El diagnóstico de madurez',
      '8 áreas, semáforo y acciones',
      'Word / PDF',
      'Ver el nivel y qué corregir',
      'Toda empresa',
    ],
    [
      'Hoja de Ruta',
      'El plan, en versión visual',
      'RADAR, mapa de calor y prioridades',
      'Presentación',
      'Comunicar el camino a la gerencia',
      'Toda empresa',
    ],
    [
      'Carta Gantt',
      'El paso a paso ejecutable',
      'Tareas, responsables, fechas y avance',
      'Excel',
      'Ejecutar y hacer seguimiento',
      'Toda empresa',
    ],
    [
      'Acompañamiento (opcional)',
      'Asesoría continua',
      'Método, benchmark y facilitación',
      'Servicio',
      alto
        ? 'Afinar y cerrar lo legal con método'
        : 'Cerrar las brechas con método',
      'Quien lo requiera',
    ],
  ];
  entregables.forEach((fila, k) =>
    rowsEnt.push(
      filaDatos(
        fila.map((t, c) =>
          c === 0
            ? { text: t, options: { bold: true, color: cNavy } }
            : { text: t },
        ),
        k % 2 === 1,
      ),
    ),
  );
  rowsEnt.push(
    grupoCell(
      alto
        ? 'EL APORTE PARA UNA EMPRESA DE EXCELENCIA'
        : 'EL APORTE DE UNA MIRADA EXTERNA',
    ),
  );
  rowsEnt.push(
    filaDatos(
      [
        {
          text: 'Mirada externa e independiente',
          options: { bold: true, color: cNavy },
        },
        {
          text: alto
            ? 'Cerrar lo legal con método; facilitar los afinamientos; benchmark de mercado'
            : 'Priorizar lo urgente; ordenar los fundamentos; benchmark de mercado',
        },
        {
          text: alto
            ? 'Del excelente al impecable'
            : 'De lo urgente a lo sostenible',
        },
        { text: 'Con método PPT HR' },
        { text: 'Analítica, desarrollo, estrategia y cumplimiento' },
        { text: 'Valor agregado' },
      ],
      false,
    ),
  );
  s7.addTable(rowsEnt, tablaOpts);
  s7.addText(
    [
      {
        text: 'El aporte de un tercero: ',
        options: { bold: true, color: cNavy },
      },
      {
        text: alto
          ? 'en una empresa de este nivel, el mayor valor de una mirada externa es cerrar los puntos legales con método y afinar lo que ya funciona muy bien, sumando benchmark de mercado y una perspectiva independiente.'
          : 'una mirada externa ayuda a priorizar sin sesgos, aporta método probado y benchmark de mercado, y sostiene la ejecución cuando el día a día aprieta.',
        options: { color: cMuted },
      },
    ],
    { x: MX, y: 6.5, w: CW, h: 0.45, fontSize: 11.5 },
  );
  pie(s7);

  // ── Slide 8: cierre ───────────────────────────────────────────────────────
  const s8 = pptx.addSlide();
  s8.background = { color: cNavy };
  s8.addText('PPT HR SOLUTIONS', {
    x: 0.7,
    y: 0.7,
    w: 8,
    h: 0.4,
    fontSize: 16,
    bold: true,
    color: cMint,
    charSpacing: 2,
  });
  s8.addText('El estándar PPT HR, y cómo seguimos', {
    x: 0.7,
    y: 2.0,
    w: 12,
    h: 0.9,
    fontSize: 40,
    bold: true,
    color: W,
  });
  // Las frases clave van resaltadas: en blanco lo que este documento deja
  // definido, en mint el entregable que sigue. Es lo que pidió Patricio.
  s8.addText(
    [
      { text: 'Esta hoja de ruta deja definido el ' },
      {
        text: 'qué, el indicador y el plazo',
        options: { bold: true, color: W },
      },
      { text: ' de cada acción. El ' },
      { text: 'paso a paso ejecutable', options: { bold: true, color: W } },
      { text: ' —tareas, responsables y fechas— se despliega en la ' },
      { text: 'Carta Gantt', options: { bold: true, color: cMint } },
      {
        text: `, y PPT HR Solutions puede acompañar a ${empresa.razonSocial} aportando una mirada externa para ${
          alto
            ? 'afinar y cerrar lo legal'
            : 'ordenar lo urgente y sostener el avance'
        }, al ritmo que defina la empresa.`,
      },
    ],
    {
      x: 0.7,
      y: 3.0,
      w: 11.8,
      h: 1.6,
      fontSize: 18,
      color: 'DCE3EE',
      lineSpacingMultiple: 1.25,
    },
  );
  rule(s8, 0.72, 5.5, 3.2, cMint, 0.04);
  s8.addText(CONTACTO_PPTHR, {
    x: 0.7,
    y: 5.8,
    w: 12,
    h: 0.4,
    fontSize: 14,
    color: 'DCE3EE',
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
