import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable, tap } from 'rxjs';
import { Request } from 'express';
import { AuditoriaService } from '../audit/auditoria.service';
import { AUDITORIA_KEY, AuditoriaMeta } from '../decorators/auditoria.decorator';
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
        const recursoId: string | undefined =
          typeof rawId === 'string'
            ? rawId
            : result && typeof result === 'object' && 'id' in result
              ? String((result as { id: unknown }).id)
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
