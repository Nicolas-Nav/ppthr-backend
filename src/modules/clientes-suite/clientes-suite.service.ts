import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CrearClienteSuiteDto } from './dto/crear-cliente-suite.dto';
import type { JwtPayload } from '../auth/jwt.strategy';

@Injectable()
export class ClientesSuiteService {
  constructor(private readonly prisma: PrismaService) {}

  // Un usuario EMPRESA solo puede ver su propio ClienteSuite.
  private assertPropietario(user: JwtPayload, clienteSuiteId: number) {
    if (user.rol === 'EMPRESA' && user.clienteSuiteId !== clienteSuiteId) {
      throw new ForbiddenException('No tienes acceso a este recurso');
    }
  }

  // Convierte una Empresa (lead) en ClienteSuite (empresa que contrató).
  // empresaId es único en ClienteSuite: una empresa se convierte una sola vez.
  async crear(dto: CrearClienteSuiteDto) {
    const empresa = await this.prisma.empresa.findUniqueOrThrow({
      where: { id: dto.empresaId },
    });

    const yaExiste = await this.prisma.clienteSuite.findUnique({
      where: { empresaId: dto.empresaId },
    });
    if (yaExiste) {
      throw new BadRequestException('Esta empresa ya es ClienteSuite');
    }

    return this.prisma.clienteSuite.create({
      data: {
        empresaId: empresa.id,
        razonSocial: empresa.razonSocial,
        rut: empresa.rut,
        contacto: dto.contacto ?? empresa.contacto,
        correo: dto.correo ?? empresa.correo,
      },
    });
  }

  async findOne(id: number, user: JwtPayload) {
    this.assertPropietario(user, id);
    return this.prisma.clienteSuite.findUnique({
      where: { id },
      include: {
        // Incluye los diagnósticos de la empresa (los usa la Suite del cliente
        // para "Mi Diagnóstico" y "Mis Informes"), más recientes primero.
        empresa: { include: { diagnosticos: { orderBy: { fecha: 'desc' } } } },
        // Nunca exponer passwordHash: se seleccionan solo los campos seguros.
        usuarios: {
          select: { id: true, nombre: true, correo: true, rol: true },
        },
        marcoEstrategico: true,
      },
    });
  }

  async findByEmpresa(empresaId: number, user: JwtPayload) {
    const clienteSuite = await this.prisma.clienteSuite.findUnique({
      where: { empresaId },
    });
    if (!clienteSuite)
      throw new NotFoundException('ClienteSuite no encontrado');
    this.assertPropietario(user, clienteSuite.id);
    return clienteSuite;
  }
}
