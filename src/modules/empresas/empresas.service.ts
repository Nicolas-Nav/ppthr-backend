import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateEmpresaDto } from './dto/create-empresa.dto';

@Injectable()
export class EmpresasService {
  constructor(private readonly prisma: PrismaService) {}

  create(dto: CreateEmpresaDto) {
    return this.prisma.empresa.create({ data: dto });
  }

  findAll() {
    return this.prisma.empresa.findMany({
      include: { diagnosticos: true },
    });
  }

  findOne(id: number) {
    return this.prisma.empresa.findUnique({
      where: { id },
      include: {
        diagnosticos: true,
        solicitudes: true,
        clienteSuite: { include: { marcoEstrategico: true } },
      },
    });
  }

  // rut ya no es único en Empresa (puede llenar el formulario más de una vez);
  // devuelve el registro más reciente con ese rut.
  findByRut(rut: string) {
    return this.prisma.empresa.findFirst({
      where: { rut },
      orderBy: { createdAt: 'desc' },
    });
  }
}
