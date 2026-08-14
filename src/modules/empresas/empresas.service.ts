import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { CorreosService } from '../correos/correos.service';
import { CatalogosService } from '../catalogos/catalogos.service';
import { EncuestasService } from '../encuestas/encuestas.service';
import { normalizarRut } from '../../common/rut';
import { VERSION_POLITICA_VIGENTE } from '../../common/politica';
import { CreateEmpresaDto } from './dto/create-empresa.dto';
import { UpdateEmpresaDto } from './dto/update-empresa.dto';

// Comparar correos sin que un cambio de mayúsculas o un espacio de más cuente
// como "otra persona".
function normalizarCorreo(correo: string): string {
  return correo.trim().toLowerCase();
}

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

    // Un RUT = una Empresa. Antes cada envío del formulario creaba una fila
    // nueva, así que la misma empresa quedaba repetida (en dev llegamos a 8
    // copias del mismo RUT) y no había forma de enlazar sus diagnósticos.
    const rut = normalizarRut(dto.rut);
    const existente = await this.prisma.empresa.findUnique({
      where: { rut },
      select: {
        id: true,
        correo: true,
        clienteSuite: { select: { id: true } },
      },
    });

    if (existente) {
      return this.repetirDiagnostico(existente, {
        ...dto,
        rut,
        sector,
        areaServicio,
        industriaCliente,
      });
    }

    // Nota: el orden importa. Toda la lógica de "este RUT ya existe" vive en
    // repetirDiagnostico(), que es el único punto donde se decide si se puede
    // tocar una ficha ajena (F-04).

    // La fecha del consentimiento la pone el servidor (no se confía en el
    // cliente): es el respaldo con hora real de cuándo se aceptó la política.
    const empresa = await this.prisma.empresa.create({
      data: {
        ...dto,
        rut,
        sector,
        areaServicio: areaServicio || null,
        industriaCliente: industriaCliente || null,
        // La versión y la fecha las estampa el servidor: son la prueba de qué
        // texto aceptó el titular, así que no pueden venir del cliente (F-11).
        versionPolitica: VERSION_POLITICA_VIGENTE,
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

  /**
   * El RUT ya existe: en vez de duplicar la empresa se le cuelga un diagnóstico
   * nuevo a la ficha que ya está.
   *
   * Tres cuidados, porque esta ruta es pública y el RUT de una empresa chilena
   * es información pública — cualquiera puede escribir el de otra:
   *
   * - Si la empresa ya es ClienteSuite se corta acá. Un cliente repite su
   *   diagnóstico con sesión iniciada (POST /encuestas/iniciar-sesion), no por
   *   el formulario abierto; si no, un tercero le mete diagnósticos en su cuenta
   *   con solo saberse el RUT.
   * - **Solo el titular del correo registrado puede continuar** (F-04). Antes
   *   se sobrescribía la ficha con lo que mandara quien llamara: se podía pisar
   *   el contacto y el correo de un tercero —secuestrando el canal por el que
   *   viajan su enlace de continuación y su informe— y además falsificar el
   *   registro de consentimiento, que es justo la prueba que exige la Ley
   *   21.719. Si el correo no coincide, no se toca nada y el enlace se manda al
   *   correo YA registrado.
   * - Nunca se devuelven los datos que ya estaban guardados (contacto, correo,
   *   teléfono): sería filtrar datos personales de un tercero. Solo vuelven los
   *   campos que la persona acaba de escribir y el token.
   */
  private async repetirDiagnostico(
    existente: {
      id: number;
      correo: string;
      clienteSuite: { id: number } | null;
    },
    datos: CreateEmpresaDto & {
      sector: string;
      areaServicio: string;
      industriaCliente: string;
    },
  ) {
    if (existente.clienteSuite) {
      throw new ConflictException(
        'Esta empresa ya tiene una cuenta en PPT HR. Inicia sesión para hacer un diagnóstico nuevo.',
      );
    }

    const mismoTitular =
      normalizarCorreo(datos.correo) === normalizarCorreo(existente.correo);

    if (!mismoTitular) {
      // Se le manda el enlace al correo registrado, no al que vino en la
      // petición: así el titular real puede retomar su diagnóstico y quien
      // escribió el RUT ajeno no obtiene nada. El mensaje no revela cuál es
      // ese correo (sería filtrar un dato personal). Se reenvía el enlace del
      // diagnóstico que YA existe: crear uno nuevo acá convertiría esta ruta en
      // un amplificador de correos y de filas contra el titular, porque
      // cualquiera puede repetir el envío sabiéndose solo el RUT.
      await this.encuestasService.reenviarLinkContinuacion(existente.id);
      throw new ConflictException(
        'Ya existe un diagnóstico para este RUT. Le enviamos un enlace para retomarlo al correo registrado.',
      );
    }

    await this.prisma.empresa.update({
      where: { id: existente.id },
      data: {
        razonSocial: datos.razonSocial,
        tamano: datos.tamano,
        sector: datos.sector,
        rubro: datos.rubro,
        nTrabajadores: datos.nTrabajadores,
        contacto: datos.contacto,
        correo: datos.correo,
        region: datos.region,
        telefono: datos.telefono ?? null,
        areaServicio: datos.areaServicio || null,
        industriaCliente: datos.industriaCliente || null,
        aceptoPrivacidad: datos.aceptoPrivacidad,
        versionPolitica: VERSION_POLITICA_VIGENTE,
        fechaConsentimiento: new Date(),
      },
    });

    const diagnostico = await this.encuestasService.iniciar(existente.id);
    return {
      id: existente.id,
      razonSocial: datos.razonSocial,
      rut: datos.rut,
      diagnostico,
    };
  }

  findAll() {
    return this.prisma.empresa.findMany({
      include: {
        diagnosticos: true,
        // Solo el id: el listado únicamente necesita saber si es ClienteSuite,
        // no sus datos. Traer la relación entera sería cargar el contacto y el
        // correo de cada cliente en una tabla que no los muestra.
        clienteSuite: { select: { id: true } },
      },
    });
  }

  async findOne(id: number) {
    const empresa = await this.prisma.empresa.findUnique({
      where: { id },
      include: {
        diagnosticos: true,
        solicitudes: true,
        clienteSuite: {
          include: {
            marcoEstrategico: true,
            // Solo para saber si ya activó: nunca se devuelven los usuarios ni,
            // por supuesto, su passwordHash.
            usuarios: { select: { passwordHash: true } },
          },
        },
      },
    });
    if (!empresa?.clienteSuite) return empresa;

    // `cuentaActiva` le dice al panel si la invitación ya se usó, para mostrar
    // "Reenviar invitación" solo mientras siga pendiente.
    const { usuarios, ...clienteSuite } = empresa.clienteSuite;
    return {
      ...empresa,
      clienteSuite: {
        ...clienteSuite,
        cuentaActiva: usuarios.some((u) => u.passwordHash !== null),
      },
    };
  }

  // El rut es único en Empresa: se busca por el formato normalizado para que
  // "153599912" y "15.359.991-2" no se traten como empresas distintas.
  findByRut(rut: string) {
    return this.prisma.empresa.findUnique({
      where: { rut: normalizarRut(rut) },
    });
  }

  async update(id: number, dto: UpdateEmpresaDto) {
    await this.prisma.empresa.findUniqueOrThrow({ where: { id } });
    const data = dto.rut ? { ...dto, rut: normalizarRut(dto.rut) } : dto;
    return this.prisma.empresa.update({ where: { id }, data });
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
