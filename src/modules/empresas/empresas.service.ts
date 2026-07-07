import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { CorreosService } from '../correos/correos.service';
import { CreateEmpresaDto } from './dto/create-empresa.dto';

@Injectable()
export class EmpresasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly correosService: CorreosService,
    private readonly configService: ConfigService,
  ) {}

  async create(dto: CreateEmpresaDto) {
    const empresa = await this.prisma.empresa.create({ data: dto });

    const adminEmail = this.configService.get<string>('app.adminEmail');
    if (adminEmail) {
      await this.correosService.avisoFormularioCompletado(
        adminEmail,
        empresa.razonSocial,
      );
    }

    return empresa;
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
