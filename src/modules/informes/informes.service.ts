import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { ClaudeService } from '../claude/claude.service';
import { ConfiguracionService } from '../configuracion/configuracion.service';
import { CorreosService } from '../correos/correos.service';
import type { JwtPayload } from '../auth/jwt.strategy';
import {
  renderPdf,
  renderPptx,
  renderXlsx,
  type EjecutivoContenido,
  type HojaRutaContenido,
  type GanttContenido,
} from './informes.renderers';
import {
  nivelDe,
  estadoDe,
  costoRotacionClp,
  estructuraRecomendada,
  type DatosDeterministas,
} from './informes.datos';
import { limpiarTextoPregunta } from '../../common/texto-pregunta';
import { ESQUEMA_POR_TIPO } from './informes.esquemas';

export interface ArchivoInforme {
  buffer: Buffer;
  filename: string;
  contentType: string;
}

@Injectable()
export class InformesService {
  private readonly logger = new Logger(InformesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly claudeService: ClaudeService,
    private readonly configuracionService: ConfiguracionService,
    private readonly correosService: CorreosService,
    private readonly config: ConfigService,
  ) {}

  // Generaciones del Ejecutivo en curso, por diagnóstico. Si dos peticiones
  // piden el informe a la vez (el cliente hace doble clic en Descargar), la
  // segunda espera a la primera en vez de disparar otra llamada a Claude:
  // serían dos cobros y dos informes para el mismo diagnóstico.
  private readonly ejecutivosEnCurso = new Map<number, Promise<unknown>>();

  /**
   * Devuelve el Informe Ejecutivo del diagnóstico y, si no existe, lo genera.
   *
   * Es la red de seguridad de la generación automática al finalizar, que es
   * best-effort: si Claude estaba sobrecargado (529) el diagnóstico igual queda
   * COMPLETADO pero sin informe, y hasta ahora no había forma de recuperarlo
   * desde la interfaz — el cliente veía "aún se está preparando" para siempre.
   */
  async asegurarEjecutivo(diagnosticoId: number): Promise<void> {
    const existe = await this.prisma.informeGenerado.findFirst({
      where: { diagnosticoId, tipo: 'EJECUTIVO' },
      select: { id: true },
    });
    if (existe) return;

    const enCurso = this.ejecutivosEnCurso.get(diagnosticoId);
    if (enCurso) {
      await enCurso;
      return;
    }

    const tarea = this.generar(diagnosticoId, 'EJECUTIVO').finally(() => {
      this.ejecutivosEnCurso.delete(diagnosticoId);
    });
    this.ejecutivosEnCurso.set(diagnosticoId, tarea);
    await tarea;
  }

  /**
   * Pide el informe a Claude y REINTENTA si la respuesta no es usable.
   *
   * Por qué existe: el 15-08-2026, en producción, Claude devolvió un JSON
   * roto (`Expected ':' after property name`, con `stop_reason=end_turn`: no
   * se cortó, salió mal). No había reintento, así que la generación en segundo
   * plano murió ahí y el cliente pagó dos veces — 2,5 minutos mirando la
   * pantalla de "finalizando" hasta que el sondeo se rindió, y otros 65
   * segundos cuando apretó "descargar" y el informe se generó en el momento.
   *
   * `ClaudeService` ya reintenta los fallos de RED y de sobrecarga. Esto cubre
   * el otro caso: la llamada fue bien pero el contenido no sirve. Como la
   * generación es estocástica, repetirla suele bastar; sale gratis salvo
   * cuando de verdad hace falta.
   */
  private async pedirContenidoAClaude(
    tipo: 'EJECUTIVO' | 'HOJA_RUTA' | 'GANTT',
    contexto: Record<string, unknown>,
    diagnosticoId: number,
  ): Promise<Prisma.InputJsonValue> {
    const INTENTOS = 3;
    let ultimoMotivo = '';

    for (let intento = 1; intento <= INTENTOS; intento++) {
      const respuesta = await this.claudeService.generarInforme(tipo, contexto);

      let crudo: Prisma.InputJsonValue;
      try {
        const texto = this.claudeService.extraerTexto(respuesta);
        crudo =
          this.claudeService.parsearJsonInforme<Prisma.InputJsonValue>(texto);
      } catch (error) {
        // Se registra la causa real (ej. stop_reason "max_tokens" = se cortó a
        // mitad de una string) para no tener que reproducirlo a ciegas.
        ultimoMotivo = `no es JSON válido (stop_reason=${respuesta.stop_reason}, ${error instanceof Error ? error.message : String(error)})`;
        this.logger.warn(
          `Informe ${tipo} del diagnóstico ${diagnosticoId}, intento ${intento}/${INTENTOS}: ${ultimoMotivo}`,
        );
        continue;
      }

      // Que sea JSON válido no basta: tiene que tener la FORMA que el
      // renderizador consume (H-15). Sin esto, un cambio de estructura pasaba
      // sin ruido, se guardaba y reventaba al descargar, con el cliente
      // delante. Es además el control final ante una inyección de prompt: lo
      // que se guarda queda reducido a los campos declarados.
      const validacion = ESQUEMA_POR_TIPO[tipo].safeParse(crudo);
      if (validacion.success) {
        if (intento > 1) {
          this.logger.log(
            `Informe ${tipo} del diagnóstico ${diagnosticoId}: correcto en el intento ${intento}.`,
          );
        }
        return validacion.data;
      }

      ultimoMotivo =
        'no tiene la forma esperada — ' +
        validacion.error.issues
          .slice(0, 5)
          .map((i) => `${i.path.join('.') || '(raíz)'}: ${i.message}`)
          .join(' · ');
      this.logger.warn(
        `Informe ${tipo} del diagnóstico ${diagnosticoId}, intento ${intento}/${INTENTOS}: ${ultimoMotivo}`,
      );
    }

    this.logger.error(
      `Informe ${tipo} del diagnóstico ${diagnosticoId}: agotados ${INTENTOS} intentos. Último motivo: ${ultimoMotivo}`,
    );
    throw new InternalServerErrorException(
      'No pudimos generar el informe. Inténtalo de nuevo en unos minutos.',
    );
  }

  async generar(
    diagnosticoId: number,
    tipo: 'EJECUTIVO' | 'HOJA_RUTA' | 'GANTT',
  ) {
    const contexto = await this.construirResumenDiagnostico(diagnosticoId);

    const contenidoJson = await this.pedirContenidoAClaude(
      tipo,
      contexto,
      diagnosticoId,
    );

    // Generar es la entrega completa: el informe nace ACTIVADO (visible en el
    // portal del cliente) y sale por correo en el mismo paso. Antes había un
    // segundo botón "Activar" y quedaban informes generados que el cliente
    // nunca recibía porque nadie lo apretaba.
    const creado = await this.prisma.informeGenerado.create({
      data: { diagnosticoId, tipo, contenidoJson, estado: 'ACTIVADO' },
    });

    // El Ejecutivo no se manda: el cliente lo descarga solo desde sus
    // resultados apenas termina el diagnóstico.
    if (tipo !== 'EJECUTIVO') {
      await this.enviarPorCorreo(creado.id);
    }

    return creado;
  }

  /**
   * Manda el informe ya renderizado al correo de la empresa.
   *
   * Best-effort a propósito: si falla el render o el SMTP se registra y se
   * sigue. El informe ya está guardado y se puede reenviar regenerándolo o
   * descargar desde el panel; perder la generación (que cuesta una llamada a
   * Claude de ~1 min) por un fallo de correo sería mucho peor.
   */
  private async enviarPorCorreo(informeId: number): Promise<void> {
    try {
      const informe = await this.prisma.informeGenerado.findUniqueOrThrow({
        where: { id: informeId },
        include: {
          diagnostico: {
            include: { empresa: { include: { clienteSuite: true } } },
          },
        },
      });
      const correo =
        informe.diagnostico.empresa.clienteSuite?.correo ??
        informe.diagnostico.empresa.correo;
      const archivo = await this.renderizarArchivo(informe);
      const frontendUrl =
        this.config.get<string>('app.frontendUrl') ?? 'http://localhost:3000';
      await this.correosService.avisoInformeActivado(
        correo,
        informe.diagnostico.empresa.razonSocial,
        informe.tipo,
        {
          filename: archivo.filename,
          content: archivo.buffer,
          contentType: archivo.contentType,
        },
        `${frontendUrl}/mis-informes`,
      );
    } catch (error) {
      this.logger.warn(
        `No se pudo mandar por correo el informe ${informeId}: ${error instanceof Error ? error.message : error}`,
      );
    }
  }

  // Activar deja el informe visible en el portal del cliente. El correo con el
  // archivo ya salió al generarlo, así que acá NO se reenvía: hacerlo dejaría
  // al cliente con dos copias del mismo documento.
  async activar(informeId: number) {
    return this.prisma.informeGenerado.update({
      where: { id: informeId },
      data: { estado: 'ACTIVADO' },
      include: {
        diagnostico: {
          include: { empresa: { include: { clienteSuite: true } } },
        },
      },
    });
  }

  // Auto-servicio: un cliente EMPRESA genera su propio Informe Ejecutivo (gratis)
  // si aún no existe — p. ej. cuando la generación automática al completar falló
  // o el diagnóstico se completó antes de que existiera. Si ya está, lo devuelve.
  // Valida que el diagnóstico sea del cliente y esté COMPLETADO.
  async generarEjecutivoCliente(diagnosticoId: number, user: JwtPayload) {
    const diagnostico = await this.prisma.diagnostico.findUnique({
      where: { id: diagnosticoId },
      include: { empresa: { include: { clienteSuite: true } } },
    });
    if (!diagnostico) throw new NotFoundException('Diagnóstico no encontrado');

    if (
      user.rol === 'EMPRESA' &&
      diagnostico.empresa.clienteSuite?.id !== user.clienteSuiteId
    ) {
      throw new ForbiddenException('No tienes acceso a este recurso');
    }
    if (diagnostico.estado !== 'COMPLETADO') {
      throw new BadRequestException(
        'El diagnóstico debe estar completado para generar el informe',
      );
    }

    const existente = await this.prisma.informeGenerado.findFirst({
      where: { diagnosticoId, tipo: 'EJECUTIVO' },
      select: { id: true, tipo: true, estado: true, fechaGeneracion: true },
    });
    if (existente) return existente;

    const creado = await this.generar(diagnosticoId, 'EJECUTIVO');
    return {
      id: creado.id,
      tipo: creado.tipo,
      estado: creado.estado,
      fechaGeneracion: creado.fechaGeneracion,
    };
  }

  // Lista los informes de un diagnóstico (metadata, sin el archivo binario:
  // eso se arma en descargar()). Un usuario EMPRESA solo ve los de su propio
  // ClienteSuite.
  async listarPorDiagnostico(diagnosticoId: number, user: JwtPayload) {
    const diagnostico = await this.prisma.diagnostico.findUnique({
      where: { id: diagnosticoId },
      include: { empresa: { include: { clienteSuite: true } } },
    });
    if (!diagnostico) throw new NotFoundException('Diagnóstico no encontrado');

    if (
      user.rol === 'EMPRESA' &&
      diagnostico.empresa.clienteSuite?.id !== user.clienteSuiteId
    ) {
      throw new ForbiddenException('No tienes acceso a este recurso');
    }

    return this.prisma.informeGenerado.findMany({
      where: { diagnosticoId },
      select: {
        id: true,
        tipo: true,
        estado: true,
        fechaGeneracion: true,
        solicitudId: true,
      },
      orderBy: { fechaGeneracion: 'desc' },
    });
  }

  // El .pdf/.pptx/.xlsx se arma al momento de la descarga, no se almacena.
  async descargar(
    informeId: number,
    user: JwtPayload,
  ): Promise<ArchivoInforme> {
    const informe = await this.prisma.informeGenerado.findUnique({
      where: { id: informeId },
      include: {
        diagnostico: {
          include: { empresa: { include: { clienteSuite: true } } },
        },
      },
    });
    if (!informe) throw new NotFoundException('Informe no encontrado');

    if (user.rol === 'EMPRESA') {
      const clienteSuiteId = informe.diagnostico.empresa.clienteSuite?.id;
      if (clienteSuiteId !== user.clienteSuiteId) {
        throw new ForbiddenException('No tienes acceso a este recurso');
      }
      // Hoja de Ruta y Carta Gantt son pagas: quedan en GENERADO hasta que
      // el admin las activa (ver activar()). El Informe Ejecutivo se activa solo.
      if (informe.estado !== 'ACTIVADO') {
        throw new ForbiddenException(
          'Este informe todavía no está disponible para descarga',
        );
      }
    }

    return this.renderizarArchivo(informe);
  }

  // Arma el .pdf/.pptx/.xlsx real a partir del contenidoJson ya guardado.
  // Común a descargar() (bajo demanda) y activar() (para adjuntarlo al
  // correo de aviso). No hace control de acceso: eso lo resuelve el caller.
  private async renderizarArchivo(informe: {
    tipo: 'EJECUTIVO' | 'HOJA_RUTA' | 'GANTT';
    diagnosticoId: number;
    contenidoJson: Prisma.JsonValue;
    fechaGeneracion: Date;
    diagnostico: {
      empresa: {
        razonSocial: string;
        tamano: string;
        sector: string;
        rubro: string;
        nTrabajadores: number;
      };
    };
  }): Promise<ArchivoInforme> {
    const empresa = {
      razonSocial: informe.diagnostico.empresa.razonSocial,
      tamano: informe.diagnostico.empresa.tamano,
      sector: informe.diagnostico.empresa.sector,
      rubro: informe.diagnostico.empresa.rubro,
    };
    const nombreArchivo = informe.diagnostico.empresa.razonSocial
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');

    switch (informe.tipo) {
      case 'EJECUTIVO': {
        const datos = await this.construirDatosDeterministas(
          informe.diagnosticoId,
          informe.diagnostico.empresa.nTrabajadores,
        );
        const buffer = await renderPdf(
          informe.contenidoJson as unknown as EjecutivoContenido,
          empresa,
          datos,
          informe.fechaGeneracion,
        );
        return {
          buffer,
          filename: `Informe_Ejecutivo_${nombreArchivo}.pdf`,
          contentType: 'application/pdf',
        };
      }
      case 'HOJA_RUTA': {
        const datos = await this.construirDatosDeterministas(
          informe.diagnosticoId,
          informe.diagnostico.empresa.nTrabajadores,
        );
        const buffer = await renderPptx(
          informe.contenidoJson as unknown as HojaRutaContenido,
          empresa,
          datos,
        );
        return {
          buffer,
          filename: `Hoja_de_Ruta_${nombreArchivo}.pptx`,
          contentType:
            'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        };
      }
      case 'GANTT': {
        const buffer = await renderXlsx(
          informe.contenidoJson as unknown as GanttContenido,
          empresa,
          informe.fechaGeneracion,
        );
        return {
          buffer,
          filename: `Carta_Gantt_${nombreArchivo}.xlsx`,
          contentType:
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        };
      }
    }
  }

  // Renderiza el Informe Ejecutivo (PDF) de un diagnóstico SIN control de
  // acceso por usuario: el Ejecutivo es gratuito y se activa solo. Lo usan el
  // envío por correo al finalizar y la descarga pública desde Resultados (que
  // se autorizan por el token del diagnóstico, no por JWT). Devuelve null si
  // aún no existe el informe (p. ej. si Claude falló al generarlo).
  async renderizarEjecutivoPorDiagnostico(
    diagnosticoId: number,
  ): Promise<ArchivoInforme | null> {
    const informe = await this.prisma.informeGenerado.findFirst({
      where: { diagnosticoId, tipo: 'EJECUTIVO' },
      orderBy: { fechaGeneracion: 'desc' },
      include: { diagnostico: { include: { empresa: true } } },
    });
    if (!informe) return null;

    const empresa = {
      razonSocial: informe.diagnostico.empresa.razonSocial,
      tamano: informe.diagnostico.empresa.tamano,
      sector: informe.diagnostico.empresa.sector,
      rubro: informe.diagnostico.empresa.rubro,
    };
    const nombreArchivo = informe.diagnostico.empresa.razonSocial
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
    const datos = await this.construirDatosDeterministas(
      informe.diagnosticoId,
      informe.diagnostico.empresa.nTrabajadores,
    );
    const buffer = await renderPdf(
      informe.contenidoJson as unknown as EjecutivoContenido,
      empresa,
      datos,
      informe.fechaGeneracion,
    );
    return {
      buffer,
      filename: `Informe_Ejecutivo_${nombreArchivo}.pdf`,
      contentType: 'application/pdf',
    };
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
        pregunta: limpiarTextoPregunta(r.pregunta.texto),
      }));

    const fortalezas = respuestas
      .filter((r) => r.esFortaleza)
      .map((r) => ({
        dimension: r.dimension,
        subarea: r.pregunta.subarea,
        pregunta: limpiarTextoPregunta(r.pregunta.texto),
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
      // Redondeados a entero antes de mandarlos: si le llegan con decimales,
      // Claude los escribe tal cual en la narrativa ("42,50% de madurez") y
      // el informe termina mostrando porcentajes con decimales.
      madurez_global_pct: Math.round(Number(diagnostico.madurezGlobalPct ?? 0)),
      nivel_global: diagnostico.nivelGlobal,
      resultado_por_dimension: diagnostico.dimensionResultados.map((d) => ({
        dimension: d.dimension,
        porcentaje: Math.round(Number(d.porcentaje)),
        nivel: d.nivel,
      })),
      brechas,
      fortalezas,
    };
  }

  // Datos que renderPdf muestra tal cual (semáforo con %, nivel, cifras en
  // pesos): salen de la BD y de las fórmulas del Motor, NUNCA de la IA.
  private async construirDatosDeterministas(
    diagnosticoId: number,
    nTrabajadores: number,
  ): Promise<DatosDeterministas> {
    const [
      diagnostico,
      resultados,
      brechasLegales,
      nCriterios,
      brechasSST,
      utmClp,
    ] = await Promise.all([
      this.prisma.diagnostico.findUniqueOrThrow({
        where: { id: diagnosticoId },
      }),
      this.prisma.dimensionResultado.findMany({
        where: { diagnosticoId },
        orderBy: { porcentaje: 'desc' },
      }),
      // Multa: brechas de dimensiones legales (NO_CUMPLE y PARCIAL — la
      // obligación existe y está a medias, así que expone igual) con tope de
      // multa; se suma el máximo del rango, como en el Motor.
      this.prisma.respuestaDiagnostico.findMany({
        where: {
          diagnosticoId,
          esBrecha: true,
          valorCumplimiento: { in: ['NO_CUMPLE', 'PARCIAL'] },
          pregunta: { multaUtmMax: { not: null } },
        },
        include: { pregunta: { select: { multaUtmMax: true } } },
      }),
      // Alcance: nº total de criterios (respuestas) evaluados en el diagnóstico.
      this.prisma.respuestaDiagnostico.count({ where: { diagnosticoId } }),
      // Brechas de Seguridad y Salud en el Trabajo (para el "Punto de atención
      // · DS 44" del Ejecutivo, que es condicional a que existan).
      this.prisma.respuestaDiagnostico.count({
        where: {
          diagnosticoId,
          esBrecha: true,
          pregunta: {
            OR: [
              {
                subarea: {
                  contains: 'SEGURIDAD Y SALUD',
                  mode: 'insensitive',
                },
              },
              {
                subarea: { contains: 'SEREMI DE SALUD', mode: 'insensitive' },
              },
              { subarea: { contains: 'psicosocial', mode: 'insensitive' } },
              { subarea: { contains: 'MUTUALIDAD', mode: 'insensitive' } },
            ],
          },
        },
      }),
      // UTM en vivo (mindicador.cl, con caché) para convertir la exposición a
      // multa de UTM a pesos.
      this.configuracionService.obtenerUtmClp(),
    ]);

    const madurezGlobalPct = Number(diagnostico.madurezGlobalPct ?? 0);
    // Preguntas que un gate OCULTAR_SI escondió porque su "control" quedó en
    // No cumple (ej. sin RIOHS no se puede cumplir con depositarlo, avisarlo,
    // etc.): nunca tienen RespuestaDiagnostico propia, pero la multa de esos
    // incumplimientos implícitos igual cuenta en la exposición total.
    const idsBrechasLegales = brechasLegales.map((r) => r.preguntaId);
    const dependientesOcultas = idsBrechasLegales.length
      ? await this.prisma.pregunta.findMany({
          where: {
            preguntaCondicionId: { in: idsBrechasLegales },
            gateTipo: 'OCULTAR_SI',
            gateValores: { has: 'no_cumple' },
            id: { notIn: idsBrechasLegales },
          },
          select: { multaUtmMax: true },
        })
      : [];
    const multaUtmTotal =
      brechasLegales.reduce(
        (suma, r) => suma + (r.pregunta.multaUtmMax ?? 0),
        0,
      ) +
      dependientesOcultas.reduce((suma, p) => suma + (p.multaUtmMax ?? 0), 0);

    return {
      madurezGlobalPct,
      nivel: nivelDe(madurezGlobalPct),
      semaforo: resultados.map((r) => {
        const porcentaje = Number(r.porcentaje);
        return {
          dimension: r.dimension,
          porcentaje,
          estado: estadoDe(porcentaje),
        };
      }),
      multaMaxClp: multaUtmTotal * utmClp,
      nLegalesAbiertas: brechasLegales.length,
      rotacionClp: costoRotacionClp(nTrabajadores),
      nTrabajadores,
      estructuraRecomendada: estructuraRecomendada(nTrabajadores),
      nCriterios,
      tieneBrechasSST: brechasSST > 0,
    };
  }
}
