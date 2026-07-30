import ExcelJS from 'exceljs';
import { type EmpresaContexto } from './shared';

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

// ==================== CARTA GANTT (XLSX) ====================

// Color de la barra de cronograma por prioridad.
const BARRA_PRIORIDAD: Record<string, string> = {
  Alta: 'FFE39A93',
  Media: 'FFF2D28C',
  Baja: 'FF9FDCC0',
};

const FASES_GANTT: { key: FaseGantt; titulo: string }[] = [
  {
    key: 'CUMPLIMIENTO',
    titulo: 'FASE 1 · CUMPLIMIENTO LEGAL · obligatorio ahora  (Sem 1–4)',
  },
  {
    key: 'FUNDAMENTOS',
    titulo:
      'FASE 2 · LA CASA ORDENADA · el estándar para su tamaño  (Sem 3–12)',
  },
  {
    key: 'RECOMENDABLES',
    titulo: 'FASE 3 · RECOMENDABLES · según crezca la empresa  (Mes 4+)',
  },
];

const ESTADOS_GANTT = ['Pendiente', 'En curso', 'Listo', 'Atrasado'];

const NSEM = 13; // Semanas 1–13 (≈ 3 meses) del cronograma de corto plazo.
const COL_SEM0 = 9; // Columna I: primera semana.
const COL_BUCKET0 = COL_SEM0 + NSEM; // Columna V: Mes 4–6 / 7–12 / Año 2.
const NCOLS = COL_BUCKET0 + 2; // Columna X.

// Igual que el entregable real: dos hojas — "Cuadro de Mando" (tablero con
// fórmulas) y "Carta Gantt" (la tabla con paso a paso y cronograma).
export async function renderXlsx(
  contenido: GanttContenido,
  empresa: EmpresaContexto,
  fechaBase: Date,
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const navy = 'FF13243F';
  const fill = (argb: string) =>
    ({ type: 'pattern', pattern: 'solid', fgColor: { argb } }) as const;
  const fmtFecha = (d: Date) =>
    `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`;
  const masDias = (d: Date, dias: number) => {
    const x = new Date(d);
    x.setDate(x.getDate() + dias);
    return x;
  };

  // El Cuadro de Mando se crea primero (queda como 1ª hoja), pero se rellena al
  // final, cuando ya conocemos los rangos de filas de la Carta Gantt.
  const cm = workbook.addWorksheet('Cuadro de Mando');
  const g = workbook.addWorksheet('Carta Gantt', {
    views: [{ state: 'frozen', xSplit: 2, ySplit: 5 }],
  });

  // ===================== Hoja "Carta Gantt" =====================
  [5, 60, 18, 12, 7, 12, 13, 10].forEach(
    (w, i) => (g.getColumn(i + 1).width = w),
  );
  for (let c = COL_SEM0; c < COL_BUCKET0; c++) g.getColumn(c).width = 3.4;
  for (let c = COL_BUCKET0; c <= NCOLS; c++) g.getColumn(c).width = 9;

  g.mergeCells(1, 1, 1, NCOLS);
  const gt1 = g.getCell('A1');
  gt1.value = `CARTA GANTT · Plan de acción · ${empresa.razonSocial}`;
  gt1.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 13 };
  gt1.fill = fill(navy);
  gt1.alignment = { vertical: 'middle', indent: 1 };
  g.getRow(1).height = 24;
  g.mergeCells(2, 1, 2, NCOLS);
  const gt2 = g.getCell('A2');
  gt2.value =
    'El paso a paso del plan. Actualiza «Estado» y «% Avance» de cada tarea; el Cuadro de Mando se recalcula solo.';
  gt2.font = { italic: true, color: { argb: 'FF5B6B85' }, size: 9 };
  gt2.alignment = { indent: 1 };

  const HEADER_ROW = 5;
  const headers = [
    '#',
    'Acción · paso a paso',
    'Responsable',
    'Inicio',
    'Días',
    'Fin',
    'Estado',
    '% Avance',
  ];
  const hrow = g.getRow(HEADER_ROW);
  headers.forEach((h, i) => (hrow.getCell(i + 1).value = h));
  for (let w = 1; w <= NSEM; w++)
    hrow.getCell(COL_SEM0 + w - 1).value = `S${w}`;
  ['Mes 4–6', 'Mes 7–12', 'Año 2'].forEach(
    (b, i) => (hrow.getCell(COL_BUCKET0 + i).value = b),
  );
  hrow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 9 };
    cell.fill = fill(navy);
    cell.alignment = {
      vertical: 'middle',
      horizontal: 'center',
      wrapText: true,
    };
  });
  hrow.height = 26;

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

    g.mergeCells(fila, 1, fila, NCOLS);
    const fh = g.getRow(fila).getCell(1);
    fh.value = fase.titulo;
    fh.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    fh.fill = fill('FF1F3A5F');
    fh.alignment = { vertical: 'middle', indent: 1 };
    g.getRow(fila).height = 18;
    fila++;

    const desde = fila;
    for (const t of tareas) {
      n++;
      const row = g.getRow(fila);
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
      row.getCell(3).value = t.responsable;
      const dias = Math.max(1, Math.round(t.duracionSemanas * 7));
      const inicio = masDias(fechaBase, Math.round((t.inicioMes - 1) * 30));
      row.getCell(4).value = fmtFecha(inicio);
      row.getCell(5).value = dias;
      row.getCell(6).value = fmtFecha(masDias(inicio, dias));
      row.getCell(7).value = 'Pendiente';
      row.getCell(8).value = 0;
      row.getCell(8).numFmt = '0"%"';

      // Barra de cronograma: semanas 1–13 + buckets Mes 4-6 / 7-12 / Año 2.
      const barra = BARRA_PRIORIDAD[t.prioridad] ?? 'FF9FDCC0';
      const semIni = Math.max(1, Math.round((t.inicioMes - 1) * 4.345) + 1);
      const semFin = semIni + t.duracionSemanas - 1;
      for (let w = semIni; w <= Math.min(NSEM, semFin); w++) {
        row.getCell(COL_SEM0 + w - 1).fill = fill(barra);
      }
      const durMeses = Math.max(1, Math.ceil(t.duracionSemanas / 4.345));
      const mesFin = t.inicioMes + durMeses - 1;
      const toca = (a: number, b: number) => t.inicioMes <= b && mesFin >= a;
      if (toca(4, 6)) row.getCell(COL_BUCKET0).fill = fill(barra);
      if (toca(7, 12)) row.getCell(COL_BUCKET0 + 1).fill = fill(barra);
      if (toca(13, 999)) row.getCell(COL_BUCKET0 + 2).fill = fill(barra);

      row.getCell(1).alignment = { vertical: 'top', horizontal: 'center' };
      row.getCell(2).alignment = { vertical: 'top', wrapText: true };
      row.getCell(3).alignment = { vertical: 'top', wrapText: true };
      [4, 5, 6, 7, 8].forEach(
        (c) =>
          (row.getCell(c).alignment = {
            vertical: 'top',
            horizontal: 'center',
          }),
      );
      row.height = Math.max(38, 12 * (1 + (t.pasos?.length ?? 0)));
      taskRows.push(fila);
      fila++;
    }
    rangoFase[fase.key] = [desde, fila - 1];
  }

  const primera = taskRows[0] ?? HEADER_ROW + 1;
  const ultima = taskRows[taskRows.length - 1] ?? HEADER_ROW + 1;

  // Estado (col G = 7): validación de lista + formato condicional por valor.
  for (const r of taskRows) {
    g.getCell(`G${r}`).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: [`"${ESTADOS_GANTT.join(',')}"`],
    };
  }
  const reglaCF = (text: string, argb: string, priority: number) => ({
    type: 'containsText' as const,
    operator: 'containsText' as const,
    text,
    priority,
    style: { fill: fill(argb) },
  });
  g.addConditionalFormatting({
    ref: `G${primera}:G${ultima}`,
    rules: [
      reglaCF('Atrasado', 'FFF8DAD7', 1),
      reglaCF('En curso', 'FFFBEFD6', 2),
      reglaCF('Listo', 'FFD6F3E6', 3),
    ],
  });
  g.autoFilter = {
    from: { row: HEADER_ROW, column: 1 },
    to: { row: HEADER_ROW, column: 8 },
  };

  // ===================== Hoja "Cuadro de Mando" =====================
  // Fórmulas cruzadas a la hoja "Carta Gantt" (Estado=G, %Avance=H, #=A).
  const S = `'Carta Gantt'!`;
  const rEstado = `${S}G${primera}:G${ultima}`;
  const rAvance = `${S}H${primera}:H${ultima}`;
  const rNum = `${S}A${primera}:A${ultima}`;
  [3, 20, 13, 13, 13, 13, 13].forEach(
    (w, i) => (cm.getColumn(i + 1).width = w),
  );

  cm.mergeCells('B1:H1');
  const c1 = cm.getCell('B1');
  c1.value = `CUADRO DE MANDO · Avance del Plan · ${empresa.razonSocial}`;
  c1.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 13 };
  c1.fill = fill(navy);
  c1.alignment = { vertical: 'middle', indent: 1 };
  cm.getRow(1).height = 26;
  cm.mergeCells('B2:H2');
  const c2 = cm.getCell('B2');
  c2.value =
    'Se alimenta solo desde la hoja «Carta Gantt»: actualiza allí «Estado» y «% Avance» y estos indicadores se recalculan.';
  c2.font = { italic: true, color: { argb: 'FF5B6B85' }, size: 9 };
  c2.alignment = { indent: 1 };

  // KPIs (etiqueta fila 3, valor fila 5), replicando el orden del entregable.
  const kpis: [string, string, string, boolean][] = [
    ['B', 'Avance global', `IFERROR(AVERAGE(${rAvance}),0)`, true],
    ['C', 'Listas', `COUNTIF(${rEstado},"Listo")`, false],
    ['D', 'En curso', `COUNTIF(${rEstado},"En curso")`, false],
    ['E', 'Pendientes', `COUNTIF(${rEstado},"Pendiente")`, false],
    ['F', 'Atrasadas', `COUNTIF(${rEstado},"Atrasado")`, false],
    ['G', 'Total tareas', `COUNT(${rNum})`, false],
  ];
  for (const [col, label, formula, esPct] of kpis) {
    const lc = cm.getCell(`${col}3`);
    lc.value = label;
    lc.font = { bold: true, size: 9, color: { argb: 'FF5B6B85' } };
    lc.alignment = { horizontal: 'center' };
    const vc = cm.getCell(`${col}5`);
    vc.value = { formula, result: 0 };
    vc.font = { bold: true, size: 18, color: { argb: navy } };
    vc.alignment = { horizontal: 'center' };
    if (esPct) vc.numFmt = '0"%"';
  }

  cm.getCell('B6').value = 'Avance por fase';
  cm.getCell('B6').font = { bold: true, size: 9, color: { argb: 'FF5B6B85' } };
  const filasFase: [number, FaseGantt, string][] = [
    [8, 'CUMPLIMIENTO', 'Fase 1 · Cumplimiento legal'],
    [9, 'FUNDAMENTOS', 'Fase 2 · La casa ordenada'],
    [10, 'RECOMENDABLES', 'Fase 3 · Recomendables'],
  ];
  for (const [r, key, label] of filasFase) {
    const lc = cm.getCell(`B${r}`);
    lc.value = label;
    lc.font = { size: 10, color: { argb: 'FF45505F' } };
    const rg = rangoFase[key];
    const vc = cm.getCell(`D${r}`);
    vc.value = rg
      ? {
          formula: `IFERROR(AVERAGE(${S}H${rg[0]}:H${rg[1]}),0)`,
          result: 0,
        }
      : 0;
    vc.numFmt = '0"%"';
    vc.font = { bold: true, size: 12, color: { argb: 'FF0B7A5E' } };
    vc.alignment = { horizontal: 'center' };
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}
