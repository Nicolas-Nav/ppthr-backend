import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { UsuariosService } from '../usuarios/usuarios.service';
import { CrearClienteSuiteDto } from './dto/crear-cliente-suite.dto';
import type { JwtPayload } from '../auth/jwt.strategy';

@Injectable()
export class ClientesSuiteService {
  private readonly logger = new Logger(ClientesSuiteService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly usuarios: UsuariosService,
  ) {}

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

    const clienteSuite = await this.prisma.clienteSuite.create({
      data: {
        empresaId: empresa.id,
        razonSocial: empresa.razonSocial,
        rut: empresa.rut,
        contacto: dto.contacto ?? empresa.contacto,
        correo: dto.correo ?? empresa.correo,
      },
    });

    // NO se revocan acá los tokens de diagnóstico, aunque H-05 lo proponía y
    // se implementó así el 14-08. Se revirtió el 15-08 porque rompía a los
    // clientes que ya pagan: la Suite muestra "Mi diagnóstico" reutilizando el
    // dashboard público (MiDiagnostico.tsx pasa `tokenContinuacion` a
    // DashboardResultados), o sea que el portal del cliente lee sus propios
    // resultados POR EL TOKEN. Al revocarlo, a todo ClienteSuite le aparecía
    // "No pudimos cargar tus resultados".
    //
    // La justificación original —"desde que hay cuenta, el acceso correcto es
    // con sesión"— era correcta como principio pero falsa como hecho: no hay
    // endpoints con sesión que devuelvan el detalle del diagnóstico.
    //
    // Sigue en pie lo que de verdad acotaba el riesgo: el token caduca a los
    // 90 días (ver DIAS_VIGENCIA_TOKEN en encuestas.service.ts).
    //
    // Para cerrar H-05 del todo hace falta primero que la Suite lea sus
    // resultados con sesión (GET con JwtAuthGuard que resuelva el diagnóstico
    // desde el clienteSuiteId del usuario) y recién ahí revocar.

    // La invitación sale en el mismo paso: antes era un segundo botón y quedaba
    // gente convertida que nunca podía entrar porque nadie lo apretaba.
    //
    // Best-effort a propósito: si el correo está mal escrito o ya lo usa otro
    // usuario, la conversión igual queda hecha. Fallar acá dejaría sin convertir
    // a un cliente que ya pagó por un problema de correo. Se devuelve el
    // resultado para que el panel avise que hay que reenviarla.
    let invitacionEnviada = false;
    try {
      await this.usuarios.invitar(clienteSuite.id);
      invitacionEnviada = true;
    } catch (error) {
      this.logger.warn(
        `ClienteSuite ${clienteSuite.id} creado, pero no se pudo enviar la invitación: ${error instanceof Error ? error.message : error}`,
      );
    }

    return { ...clienteSuite, invitacionEnviada };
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
