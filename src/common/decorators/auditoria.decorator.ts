import { SetMetadata } from '@nestjs/common';
import { AccionAuditoria } from '@prisma/client';

export const AUDITORIA_KEY = 'auditoria';

export interface AuditoriaMeta {
  accion: AccionAuditoria;
  recurso: string;
}

export const Auditoria = (accion: AccionAuditoria, recurso: string) =>
  SetMetadata(AUDITORIA_KEY, { accion, recurso } as AuditoriaMeta);
