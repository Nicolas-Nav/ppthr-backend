import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { CorreosService } from '../correos/correos.service';
import { CatalogosService } from '../catalogos/catalogos.service';
import { EncuestasService } from '../encuestas/encuestas.service';
import { CreateEmpresaDto } from './dto/create-empresa.dto';
import { UpdateEmpresaDto } from './dto/update-empresa.dto';

@Injectable()
export class EmpresasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly correosService: CorreosService,
    private readonly configService: ConfigService,
    private readonly catalogosService: CatalogosService,
    private readonly encuestasService: EncuestasService,
  ) {}

  async create(dto: CreateEmpresaDto) {
    // Resuelve sector/área/industria: si coincide con una opción fija usa la
    // canónica; si es un valor nuevo escrito en "Otro" lo normaliza (primera
    // letra mayúscula, resto minúscula). Queda solo en la Empresa, no se
    // comparte con otras. El rubro es texto libre y se guarda tal cual.
    const sector = this.catalogosService.resolver('SECTOR', dto.sector);
    const areaServicio = this.catalogosService.resolver(
      'AREA_SERVICIO',
      dto.areaServicio,
    );
    const industriaCliente = this.catalogosService.resolver(
      'INDUSTRIA',
      dto.industriaCliente,
    );

    // La fecha del consentimiento la pone el servidor (no se confía en el
    // cliente): es el respaldo con hora real de cuándo se aceptó la política.
    const empresa = await this.prisma.empresa.create({
      data: {
        ...dto,
        sector,
        areaServicio: areaServicio || null,
        industriaCliente: industriaCliente || null,
        fechaConsentimiento: new Date(),
      },
    });

    const adminEmail = this.configService.get<string>('app.adminEmail');
    if (adminEmail) {
      await this.correosService.avisoFormularioCompletado(adminEmail, empresa);
    }

    // El diagnóstico se crea acá mismo (antes el formulario público llamaba
    // después a POST /encuestas/iniciar?empresaId=N, que al ser público dejaba
    // crear diagnósticos a nombre de cualquier empresa y dispararle el correo
    // del link). Esta ruta ya está limitada a 5/min y la empresa es la que
    // acaba de crearse en esta misma petición, así que no hay id que falsear.
    const diagnostico = await this.encuestasService.iniciar(empresa.id);

    return { ...empresa, diagnostico };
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

  async update(id: number, dto: UpdateEmpresaDto) {
    await this.prisma.empresa.findUniqueOrThrow({ where: { id } });
    return this.prisma.empresa.update({ where: { id }, data: dto });
  }

  // Borrar una Empresa (lead) arrastra sus diagnósticos, respuestas, resultados,
  // informes y solicitudes (no hay cascada en el schema, se hace en transacción).
  // Se bloquea si ya se convirtió en ClienteSuite: un cliente que contrató no
  // se elimina por esta vía (la conversión es irreversible, ver ClientesSuite).
  async remove(id: number) {
    const empresa = await this.prisma.empresa.findUnique({
      where: { id },
      include: { clienteSuite: true, diagnosticos: { select: { id: true } } },
    });
    if (!empresa) throw new NotFoundException('Empresa no encontrada');
    if (empresa.clienteSuite) {
      throw new BadRequestException(
        'No se puede eliminar una Empresa que ya es ClienteSuite',
      );
    }

    const diagnosticoIds = empresa.diagnosticos.map((d) => d.id);

    await this.prisma.$transaction([
      this.prisma.respuestaDiagnostico.deleteMany({
        where: { diagnosticoId: { in: diagnosticoIds } },
      }),
      this.prisma.dimensionResultado.deleteMany({
        where: { diagnosticoId: { in: diagnosticoIds } },
      }),
      this.prisma.informeGenerado.deleteMany({
        where: { diagnosticoId: { in: diagnosticoIds } },
      }),
      this.prisma.diagnostico.deleteMany({ where: { empresaId: id } }),
      this.prisma.solicitud.deleteMany({ where: { empresaId: id } }),
      this.prisma.empresa.delete({ where: { id } }),
    ]);

    return { eliminada: true, id };
  }
}
