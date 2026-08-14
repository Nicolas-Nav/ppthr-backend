import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { CorreosService } from '../correos/correos.service';
import { AuditoriaService } from '../../common/audit/auditoria.service';

// Ley 21.719 (docs/retencion-datos.md): un lead sin ClienteSuite se borra a
// los 24 meses sin actividad. Un cliente con ClienteSuite activo nunca entra
// acá ("mientras dure el contrato"): el schema todavía no registra cuándo
// termina un contrato, así que ese caso queda fuera hasta que exista ese dato.
const MESES_RETENCION = 24;
/** Plazo del registro de auditoría. Documentado en docs/retencion-datos.md. */
const MESES_RETENCION_AUDITORIA = 12;
const HITOS_AVISO = [30, 14, 7, 1] as const;
type HitoAviso = (typeof HITOS_AVISO)[number];

function addMeses(fecha: Date, meses: number): Date {
  const d = new Date(fecha);
  d.setMonth(d.getMonth() + meses);
  return d;
}

function diasEntre(desde: Date, hasta: Date): number {
  return Math.ceil((hasta.getTime() - desde.getTime()) / 86_400_000);
}

function campoAviso(
  hito: HitoAviso,
):
  | 'avisoBorrado30En'
  | 'avisoBorrado14En'
  | 'avisoBorrado7En'
  | 'avisoBorrado1En' {
  switch (hito) {
    case 30:
      return 'avisoBorrado30En';
    case 14:
      return 'avisoBorrado14En';
    case 7:
      return 'avisoBorrado7En';
    case 1:
      return 'avisoBorrado1En';
  }
}

@Injectable()
export class RetencionService {
  private readonly logger = new Logger(RetencionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly correosService: CorreosService,
    private readonly configService: ConfigService,
    private readonly auditoriaService: AuditoriaService,
  ) {}

  /**
   * Purga del registro de auditoría (H-13).
   *
   * La IP es un dato personal y `registro_auditoria` la guarda en cada
   * operación, incluidas las rutas públicas por token. La tabla crecía sin
   * plazo declarado, que es justo lo que el resto del sistema sí resuelve para
   * `Empresa`. 12 meses es lo habitual para un log de auditoría: suficiente
   * para investigar un incidente, acotado para la minimización que pide la Ley
   * 21.719.
   *
   * A diferencia del borrado de empresas, esta purga NO depende del
   * interruptor `RETENCION_BORRADO_AUTOMATICO`: ese existe porque borrar una
   * empresa destruye el trabajo de un cliente; borrar trazas viejas es
   * mantenimiento y no tiene vuelta atrás que temer.
   *
   * Nota para cuando se aplique H-03 (rol de BD restringido): el rol de runtime
   * no podrá borrar de esta tabla —esa es la idea— así que esta purga tendrá
   * que correr como un job aparte con el rol dueño.
   */
  @Cron(CronExpression.EVERY_DAY_AT_4AM)
  async purgarAuditoria(): Promise<number> {
    const corte = addMeses(new Date(), -MESES_RETENCION_AUDITORIA);
    try {
      const { count } = await this.prisma.registroAuditoria.deleteMany({
        where: { timestamp: { lt: corte } },
      });
      if (count > 0) {
        this.logger.log(
          `Auditoría: ${count} registros anteriores a ${corte.toISOString().slice(0, 10)} eliminados.`,
        );
      }
      return count;
    } catch (error) {
      // Dos recomendaciones del análisis de seguridad chocan acá y conviene que
      // el choque se vea: H-13 pide purgar esta tabla, y H-03 le quita el
      // DELETE sobre ella al rol con el que corre la aplicación —justamente
      // para que la evidencia no la pueda borrar el proceso que la escribe—.
      //
      // Aplicados los dos, esta purga NO puede funcionar desde acá, y es
      // correcto que no funcione. Lo que no puede pasar es que falle en
      // silencio todas las noches: quedaría una tabla creciendo sin plazo y
      // una política de retención escrita que nadie aplica.
      const mensaje = error instanceof Error ? error.message : String(error);
      const sinPermiso = /permission denied|denegado/i.test(mensaje);
      if (sinPermiso) {
        this.logger.error(
          'Auditoría: el rol de la aplicación no puede borrar registro_auditoria ' +
            '(esperado si ya se aplicó el rol restringido de infra/sql/rol-runtime.sql). ' +
            'La purga tiene que correr como un job aparte con el rol dueño. ' +
            'Ver docs/retencion-datos.md.',
        );
      } else {
        this.logger.error(`Auditoría: falló la purga — ${mensaje}`);
      }
      return 0;
    }
  }

  @Cron(CronExpression.EVERY_DAY_AT_4AM)
  async ejecutarProgramado(): Promise<void> {
    if (!this.configService.get<boolean>('app.borradoAutomatico')) {
      this.logger.debug(
        'Borrado automático desactivado (RETENCION_BORRADO_AUTOMATICO != "true"): se omite.',
      );
      return;
    }
    await this.procesar();
  }

  // Separado del @Cron para poder probarlo directo sin esperar al reloj.
  async procesar(): Promise<{ avisados: number; eliminados: number }> {
    const empresas = await this.prisma.empresa.findMany({
      where: { clienteSuite: null },
      include: {
        diagnosticos: { select: { createdAt: true, completadoEn: true } },
        solicitudes: { select: { fecha: true } },
      },
    });

    const hoy = new Date();
    let avisados = 0;
    let eliminados = 0;

    for (const empresa of empresas) {
      // "Último contacto" (docs/retencion-datos.md): lo más reciente entre el
      // alta de la empresa, sus diagnósticos y sus solicitudes.
      const fechas: Date[] = [
        empresa.createdAt,
        ...empresa.diagnosticos.flatMap((d) =>
          [d.createdAt, d.completadoEn].filter((f): f is Date => f !== null),
        ),
        ...empresa.solicitudes.map((s) => s.fecha),
      ];
      const ultimoContacto = fechas.reduce((max, f) => (f > max ? f : max));
      const fechaBorrado = addMeses(ultimoContacto, MESES_RETENCION);
      const diasRestantes = diasEntre(hoy, fechaBorrado);

      if (diasRestantes <= 0) {
        await this.eliminarEmpresa(empresa.id);
        eliminados++;
        continue;
      }

      const hito = HITOS_AVISO.find((h) => h === diasRestantes);
      if (!hito) continue;

      const campo = campoAviso(hito);
      if (empresa[campo]) continue; // este aviso ya se mandó, no se duplica

      await this.correosService.avisoBorradoProximo(
        empresa.correo,
        empresa.razonSocial,
        hito,
        fechaBorrado,
      );
      await this.prisma.empresa.update({
        where: { id: empresa.id },
        data: { [campo]: hoy },
      });
      avisados++;
    }

    if (avisados || eliminados) {
      this.logger.log(
        `Retención: ${avisados} aviso(s) enviados, ${eliminados} empresa(s) eliminadas.`,
      );
    }
    return { avisados, eliminados };
  }

  // Orden por FK: informes -> respuestas/resultados -> diagnosticos ->
  // solicitudes -> empresa. Una sola transacción: o se borra todo o nada.
  private async eliminarEmpresa(empresaId: number): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.informeGenerado.deleteMany({
        where: { diagnostico: { empresaId } },
      }),
      this.prisma.respuestaDiagnostico.deleteMany({
        where: { diagnostico: { empresaId } },
      }),
      this.prisma.dimensionResultado.deleteMany({
        where: { diagnostico: { empresaId } },
      }),
      this.prisma.diagnostico.deleteMany({ where: { empresaId } }),
      this.prisma.solicitud.deleteMany({ where: { empresaId } }),
      this.prisma.empresa.delete({ where: { id: empresaId } }),
    ]);
    await this.auditoriaService.registrar({
      usuarioId: null,
      clienteSuiteId: null,
      accion: 'ELIMINAR',
      recurso: 'empresas',
      recursoId: String(empresaId),
    });
  }
}
