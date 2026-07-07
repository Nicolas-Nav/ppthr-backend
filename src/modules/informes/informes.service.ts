import { Injectable, NotFoundException } from '@nestjs/common';
import PDFDocument from 'pdfkit';
import PptxGenJS from 'pptxgenjs';
import ExcelJS from 'exceljs';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { ClaudeService } from '../claude/claude.service';

@Injectable()
export class InformesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly claudeService: ClaudeService,
  ) {}

  async generar(
    diagnosticoId: number,
    tipo: 'EJECUTIVO' | 'HOJA_RUTA' | 'GANTT',
  ) {
    const diagnostico = await this.prisma.diagnostico.findUniqueOrThrow({
      where: { id: diagnosticoId },
      include: { empresa: true, respuestas: true, dimensionResultados: true },
    });

    const respuesta = await this.claudeService.generarInforme(
      tipo,
      diagnostico,
    );
    // La respuesta de Claude no es JSON plano (es una instancia de Message);
    // se serializa antes de guardarla en la columna Json de Prisma.
    const contenidoJson = JSON.parse(
      JSON.stringify(respuesta),
    ) as Prisma.InputJsonValue;

    return this.prisma.informeGenerado.create({
      data: {
        diagnosticoId,
        tipo,
        contenidoJson,
        estado: tipo === 'EJECUTIVO' ? 'ACTIVADO' : 'GENERADO',
      },
    });
  }

  async activar(informeId: number) {
    return this.prisma.informeGenerado.update({
      where: { id: informeId },
      data: { estado: 'ACTIVADO' },
    });
  }

  // El .pdf/.pptx/.xlsx se arma al momento de la descarga, no se almacena.
  async descargar(informeId: number) {
    const informe = await this.prisma.informeGenerado.findUnique({
      where: { id: informeId },
    });
    if (!informe) throw new NotFoundException('Informe no encontrado');

    switch (informe.tipo) {
      case 'EJECUTIVO':
        return this.renderPdf(informe.contenidoJson);
      case 'HOJA_RUTA':
        return this.renderPptx(informe.contenidoJson);
      case 'GANTT':
        return this.renderXlsx(informe.contenidoJson);
    }
  }

  // TODO: mapear contenidoJson (estructurado por Claude) a las secciones reales del PDF
  private renderPdf(_contenido: unknown) {
    const doc = new PDFDocument();
    return doc;
  }

  // TODO: mapear contenidoJson a las diapositivas reales de la Hoja de Ruta
  private renderPptx(_contenido: unknown) {
    const pptx = new PptxGenJS();
    return pptx;
  }

  // TODO: mapear contenidoJson a las columnas reales de la Carta Gantt
  private renderXlsx(_contenido: unknown) {
    const workbook = new ExcelJS.Workbook();
    workbook.addWorksheet('Carta Gantt');
    return workbook;
  }
}
