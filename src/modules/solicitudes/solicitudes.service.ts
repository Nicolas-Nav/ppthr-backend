import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CrearSolicitudDto } from './dto/crear-solicitud.dto';
import { ActualizarEstadoSolicitudDto } from './dto/actualizar-estado-solicitud.dto';

@Injectable()
export class SolicitudesService {
  constructor(private readonly prisma: PrismaService) {}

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
