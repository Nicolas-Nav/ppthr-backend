import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Request, Response } from 'express';
import { urlSegura } from '../log-url';

/**
 * Filtro global de errores.
 *
 * Hace tres cosas, y las tres importan:
 *
 * 1. **Registra.** Antes no lo hacía, y como un filtro propio reemplaza al de
 *    Nest, un 500 salía al cliente sin dejar rastro: ni stack, ni mensaje, ni
 *    la URL. Rastrear el informe perdido de ago-2026 costó horas por esto.
 * 2. **Traduce los errores de Prisma.** Un `findUniqueOrThrow` sobre un id que
 *    no existe lanza P2025, que no es HttpException, así que salía como 500 en
 *    vez de 404. Y desde que `Empresa.rut` es único, dos envíos simultáneos del
 *    formulario público chocan con P2002: eso es un 409, no un 500.
 * 3. **No filtra detalles.** Al cliente le llega un mensaje genérico; el
 *    detalle real (incluida la consulta de Prisma) queda solo en el log.
 */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('Excepciones');

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const { status, message } = this.traducir(exception);
    // urlSegura: varias rutas llevan un token de un solo uso en el path (F-01).
    const ruta = `${request.method} ${urlSegura(request.url)}`;

    if (status >= 500) {
      // Solo acá va el stack: es el único caso que hay que ir a mirar.
      this.logger.error(
        `${ruta} — ${status}: ${exception instanceof Error ? exception.message : String(exception)}`,
        exception instanceof Error ? exception.stack : undefined,
      );
    } else {
      // Los 4xx son esperables (validación, sesión vencida, no encontrado):
      // una línea sin stack alcanza para saber que ocurrieron.
      this.logger.warn(`${ruta} — ${status}`);
    }

    response.status(status).json({
      statusCode: status,
      timestamp: new Date().toISOString(),
      message,
    });
  }

  private traducir(exception: unknown): {
    status: number;
    message: unknown;
  } {
    if (exception instanceof HttpException) {
      return {
        status: exception.getStatus(),
        message: exception.getResponse(),
      };
    }

    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      switch (exception.code) {
        case 'P2025': // "An operation failed because it depends on one or more records that were required but not found"
          return { status: HttpStatus.NOT_FOUND, message: 'No encontrado' };
        case 'P2002': // Violación de índice único
          return {
            status: HttpStatus.CONFLICT,
            message: 'Ya existe un registro con esos datos.',
          };
        case 'P2003': // Violación de clave foránea
          return {
            status: HttpStatus.BAD_REQUEST,
            message: 'El dato referenciado no existe o está en uso.',
          };
        default:
          return {
            status: HttpStatus.INTERNAL_SERVER_ERROR,
            message: 'Error interno del servidor',
          };
      }
    }

    return {
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      message: 'Error interno del servidor',
    };
  }
}
