import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { createHash } from 'crypto';
import { Observable, tap } from 'rxjs';
import { Request } from 'express';
import { AuditoriaService } from '../audit/auditoria.service';
import {
  AUDITORIA_KEY,
  AuditoriaMeta,
} from '../decorators/auditoria.decorator';
import { JwtPayload } from '../../modules/auth/jwt.strategy';

@Injectable()
export class AuditoriaInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly auditoriaService: AuditoriaService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const meta = this.reflector.getAllAndOverride<AuditoriaMeta | undefined>(
      AUDITORIA_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!meta) return next.handle();

    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: JwtPayload }>();

    return next.handle().pipe(
      tap((result: unknown) => {
        const rawId: unknown = request.params?.id;
        const rawToken: unknown = request.params?.token;
        const recursoId: string | undefined =
          typeof rawId === 'string'
            ? rawId
            : // Rutas públicas por token (encuestas, informe ejecutivo): se
              // guarda un hash, nunca el token en claro. Si no, la propia
              // tabla de auditoría se vuelve un almacén de credenciales
              // válidas y reintroduce el problema que cierra F-01.
              typeof rawToken === 'string'
              ? `tok:${createHash('sha256').update(rawToken).digest('hex').slice(0, 16)}`
              : result && typeof result === 'object' && 'id' in result
                ? String(result.id)
                : undefined;

        void this.auditoriaService.registrar({
          usuarioId: request.user?.sub ?? null,
          clienteSuiteId: request.user?.clienteSuiteId ?? null,
          accion: meta.accion,
          recurso: meta.recurso,
          recursoId,
          ip: request.ip,
        });
      }),
    );
  }
}
