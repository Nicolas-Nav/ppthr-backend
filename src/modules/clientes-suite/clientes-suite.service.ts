import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CrearClienteSuiteDto } from './dto/crear-cliente-suite.dto';

@Injectable()
export class ClientesSuiteService {
  constructor(private readonly prisma: PrismaService) {}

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

  findOne(id: number) {
    return this.prisma.clienteSuite.findUnique({
      where: { id },
      include: { empresa: true, usuarios: true, marcoEstrategico: true },
    });
  }

  findByEmpresa(empresaId: number) {
    return this.prisma.clienteSuite.findUnique({ where: { empresaId } });
  }
}
