import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { Observable, tap, throwError } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { urlSegura } from '../log-url';

@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger('HTTP');

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context
      .switchToHttp()
      .getRequest<{ method: string; url: string }>();
    const start = Date.now();

    return next.handle().pipe(
      tap(() => {
        this.logger.log(
          `${request.method} ${urlSegura(request.url)} — ${Date.now() - start}ms`,
        );
      }),
      // `tap(fn)` solo corre en el camino feliz, así que una petición que
      // fallaba no dejaba ni la línea de acceso: en el log parecía que nunca
      // había ocurrido. El detalle del error lo escribe HttpExceptionFilter;
      // acá solo se completa la traza con el tiempo que tardó en fallar.
      catchError((error: unknown) => {
        this.logger.warn(
          `${request.method} ${urlSegura(request.url)} — falló en ${Date.now() - start}ms`,
        );
        return throwError(() => error);
      }),
    );
  }
}
