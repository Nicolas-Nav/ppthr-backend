import {
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import PDFDocument from 'pdfkit';
import PptxGenJS from 'pptxgenjs';
import ExcelJS from 'exceljs';
import type Anthropic from '@anthropic-ai/sdk';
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
    const contexto = await this.construirResumenDiagnostico(diagnosticoId);

    const respuesta = await this.claudeService.generarInforme(tipo, contexto);

    // Claude devuelve el JSON como texto dentro de un bloque "text";
    // se parsea antes de guardarlo (contenidoJson es el reporte ya estructurado,
    // no el envoltorio crudo de la API).
    const bloqueTexto = respuesta.content.find(
      (bloque): bloque is Anthropic.TextBlock => bloque.type === 'text',
    );
    if (!bloqueTexto) {
      throw new InternalServerErrorException(
        'Claude no devolvió contenido de texto',
      );
    }

    let contenidoJson: Prisma.InputJsonValue;
    try {
      contenidoJson = JSON.parse(bloqueTexto.text) as Prisma.InputJsonValue;
    } catch {
      throw new InternalServerErrorException(
        'La respuesta de Claude no es JSON válido',
      );
    }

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

  // Arma el payload que se le manda a Claude (perfil, madurez, brechas, fortalezas)
  // según el formato descrito en "Prompts_Generacion_Tres_Informes.docx", sección 1.1.
  // Vive acá (y no en EncuestasService) para que Informes no dependa de Encuestas
  // — es Encuestas quien depende de Informes (dispara el Informe Ejecutivo al finalizar).
  private async construirResumenDiagnostico(diagnosticoId: number) {
    const diagnostico = await this.prisma.diagnostico.findUniqueOrThrow({
      where: { id: diagnosticoId },
      include: { empresa: true, dimensionResultados: true },
    });

    const respuestas = await this.prisma.respuestaDiagnostico.findMany({
      where: { diagnosticoId },
      include: { pregunta: true },
    });

    const brechas = respuestas
      .filter((r) => r.esBrecha)
      .map((r) => ({
        dimension: r.dimension,
        subarea: r.pregunta.subarea,
        pregunta: r.pregunta.texto,
      }));

    const fortalezas = respuestas
      .filter((r) => r.esFortaleza)
      .map((r) => ({
        dimension: r.dimension,
        subarea: r.pregunta.subarea,
        pregunta: r.pregunta.texto,
      }));

    return {
      perfil: {
        razon_social: diagnostico.empresa.razonSocial,
        rut: diagnostico.empresa.rut,
        tamano: diagnostico.empresa.tamano,
        sector: diagnostico.empresa.sector,
        rubro: diagnostico.empresa.rubro,
        n_trabajadores: diagnostico.empresa.nTrabajadores,
        contacto: diagnostico.empresa.contacto,
        correo: diagnostico.empresa.correo,
      },
      madurez_global_pct: diagnostico.madurezGlobalPct,
      nivel_global: diagnostico.nivelGlobal,
      resultado_por_dimension: diagnostico.dimensionResultados.map((d) => ({
        dimension: d.dimension,
        porcentaje: d.porcentaje,
        nivel: d.nivel,
      })),
      brechas,
      fortalezas,
    };
  }

  // TODO: mapear contenidoJson (estructurado por Claude, ver claude.prompts.ts) a las secciones reales del PDF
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
