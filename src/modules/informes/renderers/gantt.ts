import ExcelJS from 'exceljs';
import JSZip from 'jszip';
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
  // Excel confía en el valor cacheado de cada fórmula hasta que cambia algo de
  // lo que depende. "Total tareas" cuenta la columna A, que el cliente nunca
  // edita, así que se quedaba mostrando el 0 del caché aunque hubiera tareas.
  // Con esto el libro recalcula todo al abrirse.
  workbook.calcProperties.fullCalcOnLoad = true;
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

  const borde = (argb = 'FFD9DEE6') =>
    ({
      top: { style: 'thin', color: { argb } },
      left: { style: 'thin', color: { argb } },
      bottom: { style: 'thin', color: { argb } },
      right: { style: 'thin', color: { argb } },
    }) as const;

  cm.mergeCells('B1:H1');
  const c1 = cm.getCell('B1');
  c1.value = 'CUADRO DE MANDO  ·  Avance del Plan';
  c1.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 15 };
  c1.fill = fill(navy);
  c1.alignment = { vertical: 'middle', indent: 1 };
  cm.getRow(1).height = 30;
  cm.mergeCells('B2:H2');
  const c2 = cm.getCell('B2');
  c2.value = `${empresa.razonSocial} · se alimenta solo desde la Carta Gantt — actualiza «Estado» y «% Avance» allí`;
  c2.font = { color: { argb: 'FF45505F' }, size: 10 };
  c2.fill = fill('FFEDF2F9');
  c2.alignment = { vertical: 'middle', indent: 1, wrapText: true };
  cm.getRow(2).height = 30;

  // KPIs: etiqueta en la fila 4 y valor grande en la 5, cada uno en su caja.
  // "Avance global" va en verde y "Atrasadas" en rojo, que son los dos que se
  // miran primero.
  const kpis: [string, string, string, boolean, string, string][] = [
    [
      'B',
      'Avance global',
      `IFERROR(AVERAGE(${rAvance}),0)`,
      true,
      'FFE7F7F0',
      'FF0B7A5E',
    ],
    ['C', 'Listas', `COUNTIF(${rEstado},"Listo")`, false, 'FFF7F9FC', navy],
    [
      'D',
      'En curso',
      `COUNTIF(${rEstado},"En curso")`,
      false,
      'FFF7F9FC',
      'FF9C6A12',
    ],
    [
      'E',
      'Pendientes',
      `COUNTIF(${rEstado},"Pendiente")`,
      false,
      'FFF7F9FC',
      'FF5B6B85',
    ],
    [
      'F',
      'Atrasadas',
      `COUNTIF(${rEstado},"Atrasado")`,
      false,
      'FFFBE7E4',
      'FFB0322B',
    ],
    ['G', 'Total tareas', `COUNT(${rNum})`, false, 'FFF7F9FC', navy],
  ];
  cm.getRow(4).height = 20;
  cm.getRow(5).height = 34;
  for (const [col, label, formula, esPct, bg, colorTxt] of kpis) {
    const lc = cm.getCell(`${col}4`);
    lc.value = label;
    lc.font = { bold: true, size: 10, color: { argb: colorTxt } };
    lc.alignment = { horizontal: 'center', vertical: 'middle' };
    lc.fill = fill(bg);
    lc.border = borde();
    const vc = cm.getCell(`${col}5`);
    // El caché arranca con el valor real, no con 0: es lo que se ve antes del
    // primer recálculo (y lo que leen los visores que no recalculan).
    vc.value = {
      formula,
      result: label === 'Total tareas' ? taskRows.length : 0,
    };
    vc.font = { bold: true, size: 20, color: { argb: colorTxt } };
    vc.alignment = { horizontal: 'center', vertical: 'middle' };
    vc.fill = fill(bg);
    vc.border = borde();
    if (esPct) vc.numFmt = '0"%"';
  }

  cm.mergeCells('B7:H7');
  const c7 = cm.getCell('B7');
  c7.value = 'Avance por fase';
  c7.font = { bold: true, size: 12, color: { argb: navy } };
  c7.alignment = { vertical: 'middle' };
  cm.getRow(7).height = 24;

  const filasFase: [number, FaseGantt, string, string][] = [
    [8, 'CUMPLIMIENTO', 'Fase 1 · Cumplimiento legal', 'FFB0322B'],
    [9, 'FUNDAMENTOS', 'Fase 2 · La casa ordenada', 'FF9C6A12'],
    [10, 'RECOMENDABLES', 'Fase 3 · Recomendables', 'FF0B7A5E'],
  ];
  for (const [r, key, label, colorBarra] of filasFase) {
    cm.getRow(r).height = 22;
    cm.mergeCells(`B${r}:C${r}`);
    const lc = cm.getCell(`B${r}`);
    lc.value = label;
    lc.font = { bold: true, size: 11, color: { argb: navy } };
    lc.alignment = { vertical: 'middle', indent: 1 };
    lc.border = borde();
    const rg = rangoFase[key];
    const formula = rg
      ? `IFERROR(AVERAGE(${S}H${rg[0]}:H${rg[1]}),0)`
      : undefined;
    const vc = cm.getCell(`D${r}`);
    vc.value = formula ? { formula, result: 0 } : 0;
    vc.numFmt = '0"%"';
    vc.font = { bold: true, size: 12, color: { argb: colorBarra } };
    vc.alignment = { horizontal: 'center', vertical: 'middle' };
    vc.border = borde();
    // La barra: la celda repite el valor con formato ";;;" (no muestra texto) y
    // el formato condicional dibuja encima la barra de datos. Es el mismo truco
    // del entregable que armó Patricio a mano.
    cm.mergeCells(`E${r}:H${r}`);
    const bc = cm.getCell(`E${r}`);
    bc.value = formula ? { formula, result: 0 } : 0;
    bc.numFmt = ';;;';
    bc.border = borde();
    cm.addConditionalFormatting({
      ref: `E${r}`,
      rules: [
        {
          type: 'dataBar',
          priority: r,
          minLength: 0,
          maxLength: 100,
          color: { argb: colorBarra },
          cfvo: [
            { type: 'num', value: 0 },
            { type: 'num', value: 100 },
          ],
        } as unknown as Parameters<
          typeof cm.addConditionalFormatting
        >[0]['rules'][number],
      ],
    });
  }

  // Aviso solo si hay tareas atrasadas: la fórmula devuelve "" cuando no las
  // hay, así que la fila queda visualmente vacía en vez de mentir.
  cm.mergeCells('B12:H12');
  const c12 = cm.getCell('B12');
  c12.value = {
    formula: `IF(COUNTIF(${rEstado},"Atrasado")>0,"⚠ Hay tareas ATRASADAS — revísalas en la Carta Gantt","")`,
    result: '',
  };
  c12.font = { bold: true, size: 11, color: { argb: 'FFB0322B' } };
  c12.alignment = { vertical: 'middle', indent: 1 };
  cm.getRow(12).height = 24;
  // El fondo rojo se pinta solo cuando la celda tiene texto: si no, quedaba una
  // banda rosa permanente avisando de nada.
  cm.addConditionalFormatting({
    ref: 'B12:H12',
    rules: [
      {
        type: 'expression',
        priority: 20,
        formulae: ['LEN($B$12)>0'],
        style: { fill: fill('FFFBE7E4') },
      } as unknown as Parameters<
        typeof cm.addConditionalFormatting
      >[0]['rules'][number],
    ],
  });

  const buffer = await workbook.xlsx.writeBuffer();
  return inyectarGrafico(Buffer.from(buffer));
}

// ==================== Gráfico "Avance por fase" ====================

/**
 * Inserta un gráfico de barras nativo en la hoja "Cuadro de Mando".
 *
 * ExcelJS no tiene API de gráficos (`worksheet.addChart` no existe), así que
 * el XML se escribe a mano sobre el .xlsx ya generado: la parte del gráfico,
 * el dibujo que lo ancla, sus relaciones y los content-types.
 *
 * A diferencia del entregable que se armó a mano, este gráfico **no lleva
 * línea de tendencia**: sobre tres fases no significa nada y era lo que
 * dibujaba la diagonal y el punto suelto, además de estirar el eje a valores
 * negativos. El eje va fijo de 0 a 100%.
 */
async function inyectarGrafico(xlsx: Buffer): Promise<Buffer> {
  const zip = await JSZip.loadAsync(xlsx);

  const serie = (idx: number, color: string) =>
    `<c:dPt><c:idx val="${idx}"/><c:invertIfNegative val="0"/><c:bubble3D val="0"/><c:spPr><a:solidFill><a:srgbClr val="${color}"/></a:solidFill></c:spPr></c:dPt>`;

  const chart = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><c:roundedCorners val="0"/><c:chart><c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1200" b="1"><a:solidFill><a:srgbClr val="13243F"/></a:solidFill></a:defRPr></a:pPr><a:r><a:rPr lang="es-CL" sz="1200" b="1"/><a:t>Avance por fase</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/><c:plotArea><c:layout/><c:barChart><c:barDir val="col"/><c:grouping val="clustered"/><c:varyColors val="0"/><c:ser><c:idx val="0"/><c:order val="0"/><c:tx><c:v>Avance</c:v></c:tx>${serie(0, 'B0322B')}${serie(1, '9C6A12')}${serie(2, '0B7A5E')}<c:dLbls><c:numFmt formatCode="0&quot;%&quot;" sourceLinked="0"/><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr><c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="900" b="1"/></a:pPr><a:endParaRPr lang="es-CL"/></a:p></c:txPr><c:showLegendKey val="0"/><c:showVal val="1"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/></c:dLbls><c:cat><c:strRef><c:f>'Cuadro de Mando'!$B$8:$B$10</c:f></c:strRef></c:cat><c:val><c:numRef><c:f>'Cuadro de Mando'!$D$8:$D$10</c:f></c:numRef></c:val></c:ser><c:gapWidth val="90"/><c:axId val="111111111"/><c:axId val="222222222"/></c:barChart><c:catAx><c:axId val="111111111"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="900"/></a:pPr><a:endParaRPr lang="es-CL"/></a:p></c:txPr><c:crossAx val="222222222"/></c:catAx><c:valAx><c:axId val="222222222"/><c:scaling><c:orientation val="minMax"/><c:max val="100"/><c:min val="0"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:majorGridlines/><c:numFmt formatCode="0&quot;%&quot;" sourceLinked="0"/><c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="900"/></a:pPr><a:endParaRPr lang="es-CL"/></a:p></c:txPr><c:crossAx val="111111111"/></c:valAx></c:plotArea><c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart></c:chartSpace>`;

  // Ancla del gráfico: desde B14 hasta H30, con tamaño fijo.
  const drawing = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><xdr:twoCellAnchor><xdr:from><xdr:col>1</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>13</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>6</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>29</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to><xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="2" name="Avance por fase"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="rId1"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor></xdr:wsDr>`;

  zip.file('xl/charts/chart1.xml', chart);
  zip.file('xl/drawings/drawing1.xml', drawing);
  zip.file(
    'xl/drawings/_rels/drawing1.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart1.xml"/></Relationships>`,
  );

  // El Cuadro de Mando es la primera hoja: sheet1.xml.
  const relsPath = 'xl/worksheets/_rels/sheet1.xml.rels';
  const relDrawing =
    '<Relationship Id="rIdChart" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/>';
  const relsExistentes = zip.file(relsPath);
  if (relsExistentes) {
    const txt = await relsExistentes.async('string');
    zip.file(
      relsPath,
      txt.replace('</Relationships>', `${relDrawing}</Relationships>`),
    );
  } else {
    zip.file(
      relsPath,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relDrawing}</Relationships>`,
    );
  }

  // <drawing/> va al final de <worksheet>, después de todo lo demás: el orden
  // de los hijos es parte del esquema y Excel rechaza el archivo si se altera.
  const hojaPath = 'xl/worksheets/sheet1.xml';
  const hoja = await zip.file(hojaPath)!.async('string');
  zip.file(
    hojaPath,
    hoja.replace('</worksheet>', '<drawing r:id="rIdChart"/></worksheet>'),
  );

  const ctPath = '[Content_Types].xml';
  const ct = await zip.file(ctPath)!.async('string');
  zip.file(
    ctPath,
    ct.replace(
      '</Types>',
      '<Override PartName="/xl/charts/chart1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>' +
        '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>' +
        '</Types>',
    ),
  );

  return zip.generateAsync({ type: 'nodebuffer' });
}
