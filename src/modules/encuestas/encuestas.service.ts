import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Pregunta, RespuestaDiagnostico } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { JwtPayload } from '../auth/jwt.strategy';
import {
  InformesService,
  type ArchivoInforme,
} from '../informes/informes.service';
import { CorreosService } from '../correos/correos.service';
import { PreguntasService } from '../preguntas/preguntas.service';
import { GuardarRespuestaDto } from './dto/guardar-respuesta.dto';

/**
 * Vigencia del enlace de continuación. 90 días es holgado para responder un
 * diagnóstico (los reales se completan en días) y acota la ventana en que un
 * enlace reenviado o filtrado sigue sirviendo.
 */
const DIAS_VIGENCIA_TOKEN = 90;

@Injectable()
export class EncuestasService {
  private readonly logger = new Logger(EncuestasService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly informesService: InformesService,
    private readonly correosService: CorreosService,
    private readonly preguntasService: PreguntasService,
    private readonly configService: ConfigService,
  ) {}

  async iniciar(empresaId: number) {
    // El diagnóstico nace INICIADO (la encuesta ya empezó): así los reportes de
    // abandono y conversión distinguen "iniciados" de "completados". Pasa a
    // COMPLETADO en finalizar(). (FORMULARIO quedó en desuso.)
    const diagnostico = await this.prisma.diagnostico.create({
      data: {
        empresaId,
        estado: 'INICIADO',
        tokenExpira: new Date(
          Date.now() + DIAS_VIGENCIA_TOKEN * 24 * 60 * 60 * 1000,
        ),
      },
      include: { empresa: true },
    });

    // Único respaldo para retomar la encuesta si se pierde el token
    // (no hay endpoint de "recuperar por RUT/correo").
    await this.correosService.avisoLinkContinuacion(
      diagnostico.empresa.correo,
      diagnostico.empresa.razonSocial,
      diagnostico.tokenContinuacion,
    );

    return this.prisma.diagnostico.findUniqueOrThrow({
      where: { id: diagnostico.id },
    });
  }

  /**
   * Reenvía al correo registrado el enlace del diagnóstico más reciente de una
   * empresa; si no tiene ninguno, crea uno.
   *
   * Lo usa el alta pública cuando alguien manda un RUT que ya existe con OTRO
   * correo (F-04): el titular real recibe su enlace y quien escribió el RUT
   * ajeno no obtiene nada. Se reenvía el existente en vez de crear uno nuevo
   * para que ese camino no sirva de amplificador — si no, cualquiera podría
   * llenarle la bandeja y la tabla de diagnósticos a una empresa con solo
   * conocer su RUT.
   */
  async reenviarLinkContinuacion(empresaId: number) {
    const ultimo = await this.prisma.diagnostico.findFirst({
      where: { empresaId },
      orderBy: { createdAt: 'desc' },
      include: { empresa: true },
    });
    if (!ultimo) return this.iniciar(empresaId);

    await this.correosService.avisoLinkContinuacion(
      ultimo.empresa.correo,
      ultimo.empresa.razonSocial,
      ultimo.tokenContinuacion,
    );
    return ultimo;
  }

  // Diagnóstico nuevo para la empresa del cliente Suite con sesión. La empresa
  // sale del JWT y no de un parámetro: así no queda ningún id que el cliente
  // pueda cambiar para crear diagnósticos a nombre de otra empresa.
  async iniciarParaSesion(user: JwtPayload) {
    if (!user.clienteSuiteId) {
      throw new ForbiddenException(
        'La cuenta no está asociada a una empresa cliente.',
      );
    }
    const clienteSuite = await this.prisma.clienteSuite.findUnique({
      where: { id: user.clienteSuiteId },
      select: { empresaId: true },
    });
    if (!clienteSuite) throw new NotFoundException('Cliente no encontrado');
    return this.iniciar(clienteSuite.empresaId);
  }

  // Rehacer el diagnóstico de una empresa, autorizado por el token de uno
  // anterior suyo (lo usa el botón "Rehacer diagnóstico" de Resultados, que es
  // público): tener el token ya prueba acceso a esa empresa, igual que en el
  // resto de las rutas :token de este controller.
  /**
   * Rehacer: si ya hay un diagnóstico empezado y sin terminar, se devuelve ese
   * en vez de crear otro.
   *
   * No es solo por limpieza: `iniciar()` manda un correo, así que sin esta
   * guarda cada pulsación del botón —o cada llamada de alguien con el token—
   * era una fila más y un correo más al titular (H-04). Devolver el que ya
   * existe es además lo que la persona espera: retomar lo que dejó a medias.
   */
  async rehacer(token: string) {
    const anterior = await this.getDiagnosticoPorToken(token);
    const abierto = await this.prisma.diagnostico.findFirst({
      where: { empresaId: anterior.empresaId, estado: 'INICIADO' },
      orderBy: { createdAt: 'desc' },
    });
    if (abierto) return abierto;
    return this.iniciar(anterior.empresaId);
  }

  /**
   * Puerta única de todas las rutas `:token` (H-05).
   *
   * Un token caducado o revocado devuelve el MISMO 404 que uno inexistente, a
   * propósito: distinguirlos le confirmaría a quien prueba enlaces viejos que
   * ese diagnóstico existe y a qué empresa pertenece.
   */
  private async getDiagnosticoPorToken(token: string) {
    const diagnostico = await this.prisma.diagnostico.findUnique({
      where: { tokenContinuacion: token },
    });
    if (!diagnostico) throw new NotFoundException('Diagnóstico no encontrado');

    const vencido =
      diagnostico.tokenExpira !== null && diagnostico.tokenExpira < new Date();
    if (diagnostico.tokenRevocadoEn !== null || vencido) {
      throw new NotFoundException('Diagnóstico no encontrado');
    }
    return diagnostico;
  }

  // Trae el diagnóstico completo (estado, empresa, puntajes) — lo usa el
  // frontend para decidir si mostrar "seguir encuesta" o "ver resultados".
  /**
   * El diagnóstico del cliente que tiene la sesión abierta (H-05).
   *
   * Existe porque la Suite mostraba "Mi diagnóstico" reutilizando el dashboard
   * público, o sea leyendo POR EL TOKEN. Eso hacía imposible revocar el enlace
   * al convertir en ClienteSuite sin dejar al cliente sin sus resultados —
   * pasó en producción el 15-08.
   *
   * Con esto el acceso del cliente no depende del enlace público: se resuelve
   * desde su propio `clienteSuiteId`, así que el token puede revocarse sin
   * tocarle nada.
   */
  private async diagnosticoDeLaSesion(user: JwtPayload) {
    if (!user.clienteSuiteId) {
      throw new ForbiddenException(
        'La cuenta no está asociada a una empresa cliente.',
      );
    }
    const clienteSuite = await this.prisma.clienteSuite.findUnique({
      where: { id: user.clienteSuiteId },
      select: { empresaId: true },
    });
    if (!clienteSuite) throw new NotFoundException('Cliente no encontrado');

    // El más reciente que esté COMPLETADO: es el que la Suite muestra.
    const diagnostico = await this.prisma.diagnostico.findFirst({
      where: { empresaId: clienteSuite.empresaId, estado: 'COMPLETADO' },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
    if (!diagnostico) {
      throw new NotFoundException('Todavía no hay un diagnóstico completado');
    }
    return diagnostico.id;
  }

  /** Igual que obtenerDiagnostico, pero autorizado por la sesión (H-05). */
  async obtenerDiagnosticoDeLaSesion(user: JwtPayload) {
    return this.obtenerDiagnosticoPorId(await this.diagnosticoDeLaSesion(user));
  }

  /** Igual que obtenerProgreso, pero autorizado por la sesión (H-05). */
  async obtenerProgresoDeLaSesion(user: JwtPayload) {
    return this.obtenerProgresoPorId(await this.diagnosticoDeLaSesion(user));
  }

  async obtenerDiagnostico(token: string) {
    const diagnostico = await this.getDiagnosticoPorToken(token);
    return this.obtenerDiagnosticoPorId(diagnostico.id);
  }

  /**
   * Los datos del diagnóstico, SIN comprobar el token.
   *
   * Separado a propósito: quien llega con sesión ya demostró que la empresa es
   * suya, así que su acceso no puede depender de que el enlace público siga
   * vigente. Cuando ambas rutas compartían la validación del token, revocarlo
   * bloqueaba también al cliente — que es el error que se cometió el 15-08.
   */
  private async obtenerDiagnosticoPorId(id: number) {
    return this.prisma.diagnostico.findUnique({
      where: { id },
      include: {
        // select explícito y no `empresa: true`: la página pública de
        // resultados solo necesita identificar a la empresa. Con la relación
        // entera viajaban RUT, contacto, correo, teléfono y el registro de
        // consentimiento a cualquiera que tuviera el token (F-14).
        empresa: {
          select: {
            id: true,
            razonSocial: true,
            tamano: true,
            sector: true,
            rubro: true,
            nTrabajadores: true,
          },
        },
        dimensionResultados: true,
      },
    });
  }

  // Valor de una respuesta como texto comparable contra gateValores
  // (siempre en minúsculas, tal como vienen los gates del banco de preguntas).
  private valorComoTexto(respuesta: RespuestaDiagnostico): string | null {
    if (respuesta.valorEscala !== null) return String(respuesta.valorEscala);
    if (respuesta.valorCumplimiento !== null)
      return respuesta.valorCumplimiento.toLowerCase();
    if (respuesta.valorFactual !== null)
      return respuesta.valorFactual.toLowerCase();
    return null;
  }

  // Gates reales del banco de preguntas (61 de 194): una pregunta se
  // muestra u oculta según la respuesta de su "preguntaCondicion".
  // Sin respuesta de control todavía: OCULTAR_SI se mantiene visible
  // (nada que ocultar aún) y MOSTRAR_SI se mantiene oculta.
  private esPreguntaVisible(
    pregunta: Pregunta,
    respuestaControl: RespuestaDiagnostico | null,
  ): boolean {
    if (!pregunta.preguntaCondicionId || !pregunta.gateTipo) return true;

    const valorControl = respuestaControl
      ? this.valorComoTexto(respuestaControl)
      : null;
    const estaEnValores =
      valorControl !== null &&
      pregunta.gateValores.some((v) => v.toLowerCase() === valorControl);

    return pregunta.gateTipo === 'OCULTAR_SI' ? !estaEnValores : estaEnValores;
  }

  async guardarRespuesta(token: string, dto: GuardarRespuestaDto) {
    const diagnostico = await this.getDiagnosticoPorToken(token);
    const pregunta = await this.preguntasService.findById(dto.preguntaId);

    if (pregunta.preguntaCondicionId) {
      const respuestaControl =
        await this.prisma.respuestaDiagnostico.findUnique({
          where: {
            diagnosticoId_preguntaId: {
              diagnosticoId: diagnostico.id,
              preguntaId: pregunta.preguntaCondicionId,
            },
          },
        });
      if (!this.esPreguntaVisible(pregunta, respuestaControl)) {
        throw new BadRequestException(
          'Esta pregunta no está disponible todavía (depende de otra respuesta)',
        );
      }
    }

    if (pregunta.tipoRespuesta === 'ESCALA_1_5') {
      if (dto.valorEscala === undefined) {
        throw new BadRequestException(
          'Esta pregunta requiere valorEscala (1-5)',
        );
      }
      if (
        dto.valorCumplimiento !== undefined ||
        dto.valorFactual !== undefined
      ) {
        throw new BadRequestException('Esta pregunta solo acepta valorEscala');
      }
      // SI_PARCIAL_NO reusa la columna valorEscala pero con solo 3 valores
      // posibles (No=0, Parcial=3, Sí=5) — igual que en el HTML original.
      const valoresValidos =
        pregunta.estiloEscala === 'SI_PARCIAL_NO' ? [0, 3, 5] : [1, 2, 3, 4, 5];
      if (!valoresValidos.includes(dto.valorEscala)) {
        throw new BadRequestException(
          `Esta pregunta solo acepta valorEscala en [${valoresValidos.join(', ')}]`,
        );
      }
    } else if (pregunta.tipoRespuesta === 'CUMPLIMIENTO') {
      if (dto.valorCumplimiento === undefined) {
        throw new BadRequestException(
          'Esta pregunta requiere valorCumplimiento',
        );
      }
      if (dto.valorEscala !== undefined || dto.valorFactual !== undefined) {
        throw new BadRequestException(
          'Esta pregunta solo acepta valorCumplimiento',
        );
      }
    } else {
      // FACTUAL: no puntúa, no genera brecha ni fortaleza.
      if (dto.valorFactual === undefined) {
        throw new BadRequestException('Esta pregunta requiere valorFactual');
      }
      if (
        dto.valorEscala !== undefined ||
        dto.valorCumplimiento !== undefined
      ) {
        throw new BadRequestException('Esta pregunta solo acepta valorFactual');
      }
    }

    // PARCIAL cuenta como brecha igual que NO_CUMPLE (la obligación existe y
    // está a medias). NA no es brecha ni fortaleza: la obligación no le aplica
    // a esa empresa, así que no es un logro que mostrarle como fortaleza —
    // aunque para el % de la dimensión sí suma como cumple (ver finalizar()).
    const esBrecha =
      (dto.valorEscala !== undefined && dto.valorEscala <= 2) ||
      dto.valorCumplimiento === 'NO_CUMPLE' ||
      dto.valorCumplimiento === 'PARCIAL';
    const esFortaleza =
      (dto.valorEscala !== undefined && dto.valorEscala >= 4) ||
      dto.valorCumplimiento === 'CUMPLE';

    return this.prisma.respuestaDiagnostico.upsert({
      where: {
        diagnosticoId_preguntaId: {
          diagnosticoId: diagnostico.id,
          preguntaId: dto.preguntaId,
        },
      },
      create: {
        diagnosticoId: diagnostico.id,
        preguntaId: dto.preguntaId,
        valorEscala: dto.valorEscala,
        valorCumplimiento: dto.valorCumplimiento,
        valorFactual: dto.valorFactual,
        dimension: pregunta.dimension,
        esBrecha,
        esFortaleza,
      },
      update: {
        valorEscala: dto.valorEscala,
        valorCumplimiento: dto.valorCumplimiento,
        valorFactual: dto.valorFactual,
        esBrecha,
        esFortaleza,
      },
    });
  }

  // Banco de preguntas VISIBLES (respeta los gates) cruzado con lo ya
  // respondido — permite retomar la encuesta pre-rellenada y mostrar el
  // % de avance en vivo, global y por dimensión. Las preguntas ocultas por
  // un gate no cuentan en los totales ni se muestran.
  async obtenerProgreso(token: string) {
    const diagnostico = await this.getDiagnosticoPorToken(token);
    return this.obtenerProgresoPorId(diagnostico.id);
  }

  /** Igual, sin comprobar el token: ver obtenerDiagnosticoPorId. */
  private async obtenerProgresoPorId(diagnosticoId: number) {
    const diagnostico = { id: diagnosticoId };

    const [preguntas, respuestas] = await Promise.all([
      this.preguntasService.findAll(),
      this.prisma.respuestaDiagnostico.findMany({
        where: { diagnosticoId: diagnostico.id },
      }),
    ]);

    const respuestaPorPregunta = new Map(
      respuestas.map((r) => [r.preguntaId, r]),
    );

    const preguntasVisibles = preguntas
      .filter((pregunta) => {
        const respuestaControl = pregunta.preguntaCondicionId
          ? (respuestaPorPregunta.get(pregunta.preguntaCondicionId) ?? null)
          : null;
        return this.esPreguntaVisible(pregunta, respuestaControl);
      })
      .map((pregunta) => {
        const respuesta = respuestaPorPregunta.get(pregunta.id);
        return {
          ...pregunta,
          respondida: !!respuesta,
          valorEscala: respuesta?.valorEscala ?? null,
          valorCumplimiento: respuesta?.valorCumplimiento ?? null,
          valorFactual: respuesta?.valorFactual ?? null,
        };
      });

    const porDimension = new Map<
      string,
      { total: number; respondidas: number }
    >();
    for (const p of preguntasVisibles) {
      const acumulado = porDimension.get(p.dimension) ?? {
        total: 0,
        respondidas: 0,
      };
      acumulado.total += 1;
      if (p.respondida) acumulado.respondidas += 1;
      porDimension.set(p.dimension, acumulado);
    }

    const dimensiones = [...porDimension.entries()].map(
      ([dimension, { total, respondidas }]) => ({
        dimension,
        totalPreguntas: total,
        totalRespondidas: respondidas,
        porcentajeAvance: Math.round((respondidas / total) * 100),
        preguntas: preguntasVisibles.filter((p) => p.dimension === dimension),
      }),
    );

    const totalPreguntas = preguntasVisibles.length;
    const totalRespondidas = preguntasVisibles.filter(
      (p) => p.respondida,
    ).length;

    // Multa implícita: preguntas ocultas por un gate OCULTAR_SI cuyo control
    // (una pregunta visible respondida "No cumple") las hace imposibles de
    // cumplir (ej. sin RIOHS no se puede depositarlo) — nunca aparecen en
    // preguntasVisibles, pero su multa igual cuenta en el contador en vivo.
    const idsNoCumple = preguntasVisibles
      .filter((p) => p.valorCumplimiento === 'NO_CUMPLE')
      .map((p) => p.id);
    const dependientesOcultas = preguntas.filter(
      (p) =>
        p.preguntaCondicionId !== null &&
        idsNoCumple.includes(p.preguntaCondicionId) &&
        p.gateTipo === 'OCULTAR_SI' &&
        p.gateValores.includes('no_cumple'),
    );
    const multaImplicita = dependientesOcultas.reduce(
      (acc, p) => ({
        min: acc.min + (p.multaUtmMin ?? 0),
        max: acc.max + (p.multaUtmMax ?? 0),
      }),
      { min: 0, max: 0 },
    );

    return {
      totalPreguntas,
      totalRespondidas,
      porcentajeAvance: totalPreguntas
        ? Math.round((totalRespondidas / totalPreguntas) * 100)
        : 0,
      dimensiones,
      multaImplicita,
    };
  }

  // Convierte un % (0-100) al nivel 1-5 usado en todo el diagnóstico
  // (1 No existe ... 5 Consolidado). Aproximación por bandas de 20 puntos.
  private calcularNivel(porcentaje: number): number {
    return Math.min(5, Math.max(1, Math.ceil(porcentaje / 20)));
  }

  async finalizar(token: string) {
    const diagnostico = await this.getDiagnosticoPorToken(token);

    // Idempotente: si ya quedó COMPLETADO (ej. el cliente reintentó tras un
    // timeout de red aunque el backend sí había terminado — ver comentario
    // más abajo sobre por qué el informe/correo ya no bloquean esta llamada),
    // no repetir el flujo entero: evita duplicar el correo, gastar otra
    // llamada a Claude y pisar el `completadoEn` original.
    if (diagnostico.estado === 'COMPLETADO') {
      return this.prisma.diagnostico.findUniqueOrThrow({
        where: { id: diagnostico.id },
        include: { empresa: true },
      });
    }

    // No se cierra una encuesta incompleta: TODAS las preguntas visibles
    // (respetando los gates, igual que obtenerProgreso) deben estar respondidas.
    // El candado del 100% también vive en el front, pero esto cierra el hueco
    // de un llamado directo a la API. Las FACTUAL no puntúan pero sí se exigen.
    const [preguntas, respuestas] = await Promise.all([
      this.preguntasService.findAll(),
      this.prisma.respuestaDiagnostico.findMany({
        where: { diagnosticoId: diagnostico.id },
      }),
    ]);

    const respuestaPorPregunta = new Map(
      respuestas.map((r) => [r.preguntaId, r]),
    );
    const faltantesPorDimension: Record<string, number> = {};
    let faltan = 0;
    for (const pregunta of preguntas) {
      const respuestaControl = pregunta.preguntaCondicionId
        ? (respuestaPorPregunta.get(pregunta.preguntaCondicionId) ?? null)
        : null;
      if (!this.esPreguntaVisible(pregunta, respuestaControl)) continue;
      if (respuestaPorPregunta.has(pregunta.id)) continue;
      faltan += 1;
      faltantesPorDimension[pregunta.dimension] =
        (faltantesPorDimension[pregunta.dimension] ?? 0) + 1;
    }
    if (faltan > 0) {
      throw new BadRequestException({
        message: `Faltan ${faltan} preguntas por responder`,
        faltan,
        porDimension: faltantesPorDimension,
      });
    }

    const dimensiones = [...new Set(respuestas.map((r) => r.dimension))];

    const resultados = dimensiones.map((dimension) => {
      const delDimension = respuestas.filter((r) => r.dimension === dimension);
      const escala = delDimension.filter((r) => r.valorEscala !== null);
      // NA ya no se excluye: cuenta como cumple (pedido de Patricio, ago-2026
      // — "el no aplica no cuenta como negativo, es como la condición de
      // Cumple"). PARCIAL sí entra y cuenta como incumplimiento.
      const cumplimiento = delDimension.filter(
        (r) => r.valorCumplimiento !== null,
      );
      // La dimensión de Cumplimiento Legal es la única que usa valorCumplimiento
      // (equivale a isDTk() en el Motor original) — se excluye del promedio global.
      const esDimensionLegal = escala.length === 0 && cumplimiento.length > 0;

      let porcentaje = 0;
      if (escala.length > 0) {
        const promedio =
          escala.reduce((suma, r) => suma + (r.valorEscala ?? 0), 0) /
          escala.length;
        porcentaje = (promedio / 5) * 100;
      } else if (cumplimiento.length > 0) {
        const cumple = cumplimiento.filter(
          (r) =>
            r.valorCumplimiento === 'CUMPLE' || r.valorCumplimiento === 'NA',
        ).length;
        porcentaje = (cumple / cumplimiento.length) * 100;
      }

      return {
        dimension,
        porcentaje,
        nivel: this.calcularNivel(porcentaje),
        esDimensionLegal,
      };
    });

    await this.prisma.dimensionResultado.deleteMany({
      where: { diagnosticoId: diagnostico.id },
    });
    if (resultados.length > 0) {
      await this.prisma.dimensionResultado.createMany({
        data: resultados.map((r) => ({
          diagnosticoId: diagnostico.id,
          dimension: r.dimension,
          porcentaje: r.porcentaje,
          nivel: r.nivel,
        })),
      });
    }

    // Igual que globalScore() del Motor: el promedio global de madurez
    // considera solo las dimensiones de gestión, NO la legal (Cumplimiento
    // Legal se reporta aparte, no "promedia" con lo demás).
    const resultadosGestion = resultados.filter((r) => !r.esDimensionLegal);
    const madurezGlobalPct = resultadosGestion.length
      ? resultadosGestion.reduce((suma, r) => suma + r.porcentaje, 0) /
        resultadosGestion.length
      : 0;

    const diagnosticoActualizado = await this.prisma.diagnostico.update({
      where: { id: diagnostico.id },
      data: {
        estado: 'COMPLETADO',
        completadoEn: new Date(),
        madurezGlobalPct,
        nivelGlobal: this.calcularNivel(madurezGlobalPct),
      },
      include: { empresa: true },
    });

    // Informe Ejecutivo (gratis) + correo de aviso: mejor esfuerzo Y EN
    // SEGUNDO PLANO — no se esperan (`await`) antes de responder. Antes se
    // esperaban acá mismo: si Claude estaba sobrecargado (529 "Overloaded")
    // la llamada podía demorar 90+ segundos, y en ese tiempo el proxy/
    // navegador cortaba la conexión ("socket hang up") aunque el diagnóstico
    // ya había quedado COMPLETADO en la base — el usuario veía "No se pudo
    // finalizar" sobre un diagnóstico que en realidad sí terminó. El informe
    // se puede regenerar después desde /informes si esto falla.
    this.generarInformeYAvisar(
      diagnosticoActualizado.id,
      diagnosticoActualizado.empresa.correo,
      diagnosticoActualizado.empresa.razonSocial,
      token,
    ).catch((error) => {
      this.logger.error(
        `Fallo inesperado generando informe/correo post-finalizar del diagnóstico ${diagnosticoActualizado.id}: ${error instanceof Error ? error.message : error}`,
      );
    });

    return diagnosticoActualizado;
  }

  // Extraído de finalizar(): se dispara sin esperar (ver comentario ahí).
  // Cada paso ya es mejor-esfuerzo por separado (try/catch propio) — el
  // .catch() de arriba es solo la red de seguridad final.
  private async generarInformeYAvisar(
    diagnosticoId: number,
    empresaCorreo: string,
    empresaRazonSocial: string,
    token: string,
  ): Promise<void> {
    try {
      await this.informesService.generar(diagnosticoId, 'EJECUTIVO');
    } catch (error) {
      this.logger.warn(
        `No se pudo generar el Informe Ejecutivo del diagnóstico ${diagnosticoId}: ${error instanceof Error ? error.message : error}`,
      );
    }

    // Renderiza el PDF (si el informe se generó) para adjuntarlo al correo. Si
    // falla o no existe, el correo sale igual sin adjunto (best-effort).
    let adjunto:
      { filename: string; content: Buffer; contentType: string } | undefined;
    try {
      const archivo =
        await this.informesService.renderizarEjecutivoPorDiagnostico(
          diagnosticoId,
        );
      if (archivo) {
        adjunto = {
          filename: archivo.filename,
          content: archivo.buffer,
          contentType: archivo.contentType,
        };
      }
    } catch (error) {
      this.logger.warn(
        `No se pudo renderizar el Informe Ejecutivo del diagnóstico ${diagnosticoId} para el correo: ${error instanceof Error ? error.message : error}`,
      );
    }

    const frontendUrl =
      this.configService.get<string>('app.frontendUrl') ??
      'http://localhost:3000';
    await this.correosService.avisoEncuestaCompletada(
      empresaCorreo,
      empresaRazonSocial,
      adjunto,
      // Token en el fragmento, no en la ruta (H-01).
      `${frontendUrl}/resultados#${token}`,
    );
  }

  // Estado liviano del Informe Ejecutivo: solo confirma si ya existe la fila
  // (sin renderizar el PDF, que es lo caro) — para que el frontend haga
  // polling mientras se genera en segundo plano tras finalizar().
  async estadoEjecutivo(token: string): Promise<{ listo: boolean }> {
    const diagnostico = await this.getDiagnosticoPorToken(token);
    const informe = await this.prisma.informeGenerado.findFirst({
      where: { diagnosticoId: diagnostico.id, tipo: 'EJECUTIVO' },
      select: { id: true },
    });
    return { listo: !!informe };
  }

  // Descarga pública del Informe Ejecutivo (PDF), autorizada por el token del
  // diagnóstico (igual que el resto de /encuestas/:token/*). La usa el botón de
  // descarga en la página de Resultados. El Ejecutivo es gratuito.
  async descargarEjecutivoPublico(token: string): Promise<ArchivoInforme> {
    const diagnostico = await this.getDiagnosticoPorToken(token);

    // Si la generación automática al finalizar falló (ej. Claude sobrecargado),
    // se genera acá en vez de dejar al cliente con un 404 eterno. Tarda ~1 min
    // la primera vez; las siguientes descargas ya salen del JSON guardado.
    if (diagnostico.estado === 'COMPLETADO') {
      try {
        await this.informesService.asegurarEjecutivo(diagnostico.id);
      } catch (error) {
        this.logger.warn(
          `No se pudo generar el Informe Ejecutivo del diagnóstico ${diagnostico.id} al descargarlo: ${error instanceof Error ? error.message : error}`,
        );
      }
    }

    const archivo =
      await this.informesService.renderizarEjecutivoPorDiagnostico(
        diagnostico.id,
      );
    if (!archivo) {
      throw new NotFoundException(
        'El Informe Ejecutivo todavía no está disponible.',
      );
    }
    return archivo;
  }
}
