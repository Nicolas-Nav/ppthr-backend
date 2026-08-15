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

    // Los enlaces públicos de diagnóstico de esta empresa dejan de servir
    // (H-05). Desde que hay cuenta, el acceso correcto es con sesión — y desde
    // el 15-08 eso es un hecho, no una intención: la Suite lee sus resultados
    // por GET /encuestas/mio, que resuelve el diagnóstico desde el
    // clienteSuiteId del usuario.
    //
    // Esto se intentó una vez ANTES de que ese endpoint existiera y dejó a
    // todo cliente de pago con "No pudimos cargar tus resultados", porque el
    // portal leía por el mismo token que se estaba revocando. El orden importa:
    // primero el acceso con sesión, después la revocación.
    await this.prisma.diagnostico.updateMany({
      where: { empresaId: empresa.id, tokenRevocadoEn: null },
      data: { tokenRevocadoEn: new Date() },
    });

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
