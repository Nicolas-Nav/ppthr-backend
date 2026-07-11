// Arma los 3 entregables reales a partir del contenidoJson que devuelve
// Claude (ver la forma exacta de cada JSON en claude.prompts.ts) más los
// datos de la empresa. Estructura basada en los entregables reales de
// referencia (Informes entregables diagnostico/*.docx|pptx|xlsx).
import PDFDocument from 'pdfkit';
import PptxGenJS from 'pptxgenjs';
import ExcelJS from 'exceljs';

const NAVY = '#13243F';
const MINT = '#00C896';
const GREEN = '#0B7A5E';
const RED = '#B0322B';
const GRAY = '#5B6B85';
const LINE = '#D9DEE6';

export interface EjecutivoContenido {
  resumenEjecutivo: string;
  dondeEstasHoy: {
    dimension: string;
    nivel: number;
    interpretacion: string;
  }[];
  tusPrioridades: {
    titulo: string;
    queEs: string;
    porQueImporta: string;
    costoDesorden: string;
  }[];
  tusFortalezas: string[];
  proximoPaso: string;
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

export interface GanttContenido {
  tareas: {
    fase: string;
    tarea: string;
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
}

function formatearFecha(fecha: Date): string {
  return fecha.toLocaleDateString('es-CL', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

// ==================== INFORME EJECUTIVO (PDF) ====================

export async function renderPdf(
  contenido: EjecutivoContenido,
  empresa: EmpresaContexto,
  fechaGeneracion: Date,
): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 56 });
  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));
  const fin = new Promise<Buffer>((resolve) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
  });

  const anchoUtil =
    doc.page.width - doc.page.margins.left - doc.page.margins.right;

  // Portada
  doc
    .fillColor(NAVY)
    .font('Helvetica-Bold')
    .fontSize(34)
    .text('PPT', { continued: false });
  doc.rect(doc.x, doc.y, 90, 4).fill(MINT);
  doc.moveDown(0.3);
  doc.fillColor(NAVY).fontSize(11).font('Helvetica-Bold').text('HR SOLUTIONS');
  doc.moveDown(3);
  doc
    .fillColor(NAVY)
    .font('Helvetica-Bold')
    .fontSize(26)
    .text('INFORME EJECUTIVO', { align: 'center' });
  doc
    .fillColor(GRAY)
    .font('Helvetica')
    .fontSize(13)
    .text('Diagnóstico de Madurez en Gestión de Personas', {
      align: 'center',
    });
  doc.moveDown(2);
  doc
    .fillColor(GRAY)
    .fontSize(10)
    .font('Helvetica-Oblique')
    .text('Preparado exclusivamente para', { align: 'center' });
  doc
    .fillColor(NAVY)
    .font('Helvetica-Bold')
    .fontSize(15)
    .text(empresa.razonSocial, { align: 'center' });
  doc
    .fillColor(GRAY)
    .font('Helvetica')
    .fontSize(10)
    .text(
      `${empresa.tamano} · ${empresa.sector} · ${formatearFecha(fechaGeneracion)}`,
      {
        align: 'center',
      },
    );
  doc.moveDown(1);
  doc
    .fillColor(GRAY)
    .fontSize(9)
    .font('Helvetica-Oblique')
    .text('Documento confidencial · de uso reservado', { align: 'center' });

  function seccion(numero: number, titulo: string) {
    doc.addPage();
    doc
      .fillColor(MINT)
      .font('Helvetica-Bold')
      .fontSize(16)
      .text(String(numero), doc.page.margins.left, doc.page.margins.top, {
        continued: true,
      });
    doc.fillColor(NAVY).text(`  ·  ${titulo}`);
    doc
      .moveTo(doc.page.margins.left, doc.y + 4)
      .lineTo(doc.page.width - doc.page.margins.right, doc.y + 4)
      .strokeColor(LINE)
      .stroke();
    doc.moveDown(1.2);
  }

  function parrafo(texto: string) {
    doc
      .fillColor('#262B33')
      .font('Helvetica')
      .fontSize(11)
      .text(texto, { width: anchoUtil, align: 'justify' });
    doc.moveDown(0.8);
  }

  // 1. Resumen ejecutivo
  seccion(1, 'Resumen ejecutivo');
  parrafo(contenido.resumenEjecutivo);

  // 2. Dónde estás hoy
  seccion(2, 'Dónde estás hoy');
  for (const item of contenido.dondeEstasHoy) {
    doc
      .fillColor(NAVY)
      .font('Helvetica-Bold')
      .fontSize(11)
      .text(`${item.dimension} — Nivel ${item.nivel}`);
    doc
      .fillColor('#262B33')
      .font('Helvetica')
      .fontSize(10.5)
      .text(item.interpretacion, { width: anchoUtil });
    doc.moveDown(0.6);
  }

  // 3. Tus prioridades
  seccion(3, 'Tus prioridades');
  contenido.tusPrioridades.forEach((p, i) => {
    if (doc.y > doc.page.height - doc.page.margins.bottom - 120) doc.addPage();
    const xInicio = doc.page.margins.left;
    const yInicio = doc.y;
    const altoBarra = 22;
    doc.rect(xInicio, yInicio, anchoUtil, altoBarra).fill(RED);
    doc
      .fillColor('#FFFFFF')
      .font('Helvetica-Bold')
      .fontSize(11)
      .text(`  ${i + 1}. ${p.titulo}`, xInicio + 6, yInicio + 6, {
        width: anchoUtil - 12,
      });
    doc.x = xInicio;
    doc.y = yInicio + altoBarra + 8;
    doc
      .fillColor(NAVY)
      .font('Helvetica-Bold')
      .fontSize(10)
      .text('Qué es: ', { continued: true });
    doc
      .fillColor('#262B33')
      .font('Helvetica')
      .text(p.queEs, { width: anchoUtil });
    doc
      .fillColor(NAVY)
      .font('Helvetica-Bold')
      .fontSize(10)
      .text('Por qué importa: ', { continued: true });
    doc
      .fillColor('#262B33')
      .font('Helvetica')
      .text(p.porQueImporta, { width: anchoUtil });
    doc
      .fillColor(NAVY)
      .font('Helvetica-Bold')
      .fontSize(10)
      .text('Costo del desorden: ', { continued: true });
    doc
      .fillColor('#262B33')
      .font('Helvetica')
      .text(p.costoDesorden, { width: anchoUtil });
    doc.moveDown(1);
  });

  // 4. Tus fortalezas
  seccion(4, 'Tus fortalezas');
  for (const f of contenido.tusFortalezas) {
    const yFila = doc.y;
    doc.circle(doc.page.margins.left + 4, yFila + 6, 3).fill(GREEN);
    doc
      .fillColor('#262B33')
      .font('Helvetica')
      .fontSize(11)
      .text(f, doc.page.margins.left + 14, yFila, { width: anchoUtil - 14 });
    doc.moveDown(0.4);
  }

  // 5. Próximo paso
  seccion(5, 'Próximo paso');
  doc.rect(doc.x, doc.y, anchoUtil, 1).fill(LINE);
  doc.moveDown(0.4);
  parrafo(contenido.proximoPaso);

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

export async function renderXlsx(contenido: GanttContenido): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const hoja = workbook.addWorksheet('Carta Gantt');

  hoja.columns = [
    { header: 'Fase', key: 'fase', width: 28 },
    { header: 'Tarea', key: 'tarea', width: 42 },
    { header: 'Dimensión', key: 'dimension', width: 24 },
    { header: 'Prioridad', key: 'prioridad', width: 12 },
    { header: 'Responsable', key: 'responsable', width: 22 },
    { header: 'Inicio (mes)', key: 'inicioMes', width: 12 },
    { header: 'Duración (semanas)', key: 'duracionSemanas', width: 16 },
  ];

  const headerRow = hoja.getRow(1);
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF13243F' },
    };
    cell.alignment = { vertical: 'middle' };
  });
  headerRow.height = 20;

  const tareasOrdenadas = [...contenido.tareas].sort(
    (a, b) => a.inicioMes - b.inicioMes,
  );

  for (const tarea of tareasOrdenadas) {
    const fila = hoja.addRow({
      fase: tarea.fase,
      tarea: tarea.tarea,
      dimension: tarea.dimension,
      prioridad: tarea.prioridad,
      responsable: tarea.responsable,
      inicioMes: tarea.inicioMes,
      duracionSemanas: tarea.duracionSemanas,
    });
    fila.alignment = { wrapText: true, vertical: 'top' };
    const colorFondo = COLOR_PRIORIDAD[tarea.prioridad];
    if (colorFondo) {
      fila.getCell('prioridad').fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: colorFondo },
      };
    }
  }

  hoja.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: 7 },
  };
  hoja.views = [{ state: 'frozen', ySplit: 1 }];

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}
