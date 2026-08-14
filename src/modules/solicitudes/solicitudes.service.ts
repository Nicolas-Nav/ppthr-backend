import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TipoServicio } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CorreosService } from '../correos/correos.service';
import { CrearSolicitudDto } from './dto/crear-solicitud.dto';
import { CrearSolicitudPublicaDto } from './dto/crear-solicitud-publica.dto';
import { ActualizarEstadoSolicitudDto } from './dto/actualizar-estado-solicitud.dto';

// Precios fijos por servicio (UF), definidos por Patricio. El cliente NO los
// manda: los fija el sistema para evitar manipulación.
const PRECIOS_UF: Record<TipoServicio, number> = {
  PLAN_ACCION: 0.5,
  ACOMPANAMIENTO: 4,
};

@Injectable()
export class SolicitudesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly correos: CorreosService,
    private readonly config: ConfigService,
  ) {}

  // Solicitud pública desde la pantalla de Resultados: el token del diagnóstico
  // actúa de credencial (resuelve la empresa) y el monto lo fija el sistema.
  // Deja la Solicitud en SOLICITADO y avisa al admin por correo (best-effort).
  async crearPublica(dto: CrearSolicitudPublicaDto) {
    const diagnostico = await this.prisma.diagnostico.findUnique({
      where: { tokenContinuacion: dto.token },
      include: { empresa: true },
    });
    // Mismas condiciones que en EncuestasService (H-05): esta ruta autoriza por
    // el mismo token y genera una solicitud comercial A NOMBRE de la empresa,
    // así que un enlace viejo o revocado no puede seguir sirviendo. Mismo 404
    // en los tres casos para no confirmar que el diagnóstico existe.
    const vencido =
      diagnostico?.tokenExpira != null && diagnostico.tokenExpira < new Date();
    if (!diagnostico || diagnostico.tokenRevocadoEn !== null || vencido) {
      throw new NotFoundException('Diagnóstico no encontrado');
    }

    const montoUf = PRECIOS_UF[dto.tipoServicio];
    await this.prisma.solicitud.create({
      data: {
        empresaId: diagnostico.empresaId,
        tipoServicio: dto.tipoServicio,
        montoUf,
      },
    });

    const adminEmail = this.config.get<string>('app.adminEmail') ?? '';
    await this.correos.avisoSolicitudPlan(
      adminEmail,
      diagnostico.empresaId,
      diagnostico.empresa.razonSocial,
      dto.tipoServicio,
      montoUf,
    );

    // No se devuelven ids internos al público.
    return { ok: true };
  }

  // El pedido hoy se dispara por WhatsApp (ver botones "Solicitar plan" /
  // "Quiero acompañamiento" del Motor), no por un formulario — el admin
  // registra la Solicitud a mano tras esa conversación.
  async crear(dto: CrearSolicitudDto) {
    await this.prisma.empresa.findUniqueOrThrow({
      where: { id: dto.empresaId },
    });
    return this.prisma.solicitud.create({ data: dto });
  }

  async actualizarEstado(id: number, dto: ActualizarEstadoSolicitudDto) {
    const solicitud = await this.prisma.solicitud.findUnique({
      where: { id },
    });
    if (!solicitud) throw new NotFoundException('Solicitud no encontrada');
    return this.prisma.solicitud.update({
      where: { id },
      data: { estado: dto.estado },
    });
  }

  findOne(id: number) {
    return this.prisma.solicitud.findUnique({
      where: { id },
      include: { informes: true },
    });
  }

  findByEmpresa(empresaId: number) {
    return this.prisma.solicitud.findMany({
      where: { empresaId },
      orderBy: { fecha: 'desc' },
    });
  }
}
