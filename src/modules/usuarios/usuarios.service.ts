import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'crypto';
import * as bcrypt from 'bcrypt';

// Coste de bcrypt. OWASP recomienda 12 hoy; subirlo no requiere migración —
// los hashes viejos (cost 10) siguen verificándose con bcrypt.compare.
const BCRYPT_COST = 12;

/**
 * Los tokens de un solo uso se guardan HASHEADOS.
 *
 * El token viaja en el enlace del correo (así funciona el flujo), pero en la
 * base solo queda su SHA-256: un volcado de `usuarios` ya no entrega
 * credenciales usables para tomar cuentas (F-01b). No lleva sal ni bcrypt a
 * propósito — son 256 bits aleatorios, no contraseñas: no hay diccionario que
 * atacar y el lookup tiene que ser una búsqueda por índice.
 */
function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
import { PrismaService } from '../../prisma/prisma.service';
import { CorreosService } from '../correos/correos.service';
import { CrearUsuarioDto } from './dto/crear-usuario.dto';

const SELECT_SIN_PASSWORD = {
  id: true,
  nombre: true,
  correo: true,
  rol: true,
  clienteSuiteId: true,
  createdAt: true,
} as const;

const DIAS_VALIDEZ_INVITACION = 7;
const HORAS_VALIDEZ_RESET = 1;

@Injectable()
export class UsuariosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly correos: CorreosService,
    private readonly config: ConfigService,
  ) {}

  findByCorreo(correo: string) {
    return this.prisma.usuario.findUnique({ where: { correo } });
  }

  async create(dto: CrearUsuarioDto) {
    if (dto.rol === 'ADMIN' && dto.clienteSuiteId !== undefined) {
      throw new BadRequestException(
        'Un usuario ADMIN no debe tener clienteSuiteId',
      );
    }
    if (dto.rol === 'EMPRESA' && dto.clienteSuiteId === undefined) {
      throw new BadRequestException(
        'Un usuario EMPRESA requiere clienteSuiteId',
      );
    }

    const existente = await this.findByCorreo(dto.correo);
    if (existente) {
      throw new BadRequestException('Ya existe un usuario con ese correo');
    }

    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_COST);
    // select explícito: el passwordHash nunca sale de este método.
    return this.prisma.usuario.create({
      data: {
        nombre: dto.nombre,
        correo: dto.correo,
        passwordHash,
        rol: dto.rol,
        clienteSuiteId: dto.clienteSuiteId,
      },
      select: SELECT_SIN_PASSWORD,
    });
  }

  validarPassword(passwordPlano: string, passwordHash: string) {
    return bcrypt.compare(passwordPlano, passwordHash);
  }

  // ── Invitación de cuenta (opción B, Ley 21.719) ─────────────────────────────
  // El admin invita a la empresa; el sistema crea el usuario SIN contraseña y le
  // envía un link para que el propio cliente la defina. Nadie más la conoce.
  async invitar(clienteSuiteId: number) {
    const cs = await this.prisma.clienteSuite.findUnique({
      where: { id: clienteSuiteId },
      include: { usuarios: true },
    });
    if (!cs) throw new NotFoundException('ClienteSuite no encontrado');
    if (!cs.correo) {
      throw new BadRequestException(
        'La empresa no tiene correo registrado para enviar la invitación',
      );
    }

    // Si ya activó su cuenta, no se reinvita.
    if (cs.usuarios.some((u) => u.passwordHash)) {
      throw new BadRequestException('Esta empresa ya tiene una cuenta activa');
    }

    const token = randomBytes(32).toString('hex');
    const expira = new Date(
      Date.now() + DIAS_VALIDEZ_INVITACION * 24 * 60 * 60 * 1000,
    );
    const nombre = cs.contacto ?? cs.razonSocial;
    const pendiente = cs.usuarios.find((u) => !u.passwordHash);

    if (pendiente) {
      // Reenvío: renueva el token del usuario pendiente.
      await this.prisma.usuario.update({
        where: { id: pendiente.id },
        data: {
          tokenActivacion: hashToken(token),
          tokenActivacionExpira: expira,
        },
      });
    } else {
      const correoTomado = await this.findByCorreo(cs.correo);
      if (correoTomado) {
        throw new BadRequestException(
          'Ya existe un usuario con ese correo en el sistema',
        );
      }
      await this.prisma.usuario.create({
        data: {
          nombre,
          correo: cs.correo,
          rol: 'EMPRESA',
          clienteSuiteId: cs.id,
          tokenActivacion: hashToken(token),
          tokenActivacionExpira: expira,
        },
      });
    }

    const base =
      this.config.get<string>('app.frontendUrl') ?? 'http://localhost:3000';
    await this.correos.invitacionCuenta(
      cs.correo,
      nombre,
      cs.razonSocial,
      // El token va en el FRAGMENTO, no en el path (H-01): el navegador nunca
      // manda lo que va tras '#' al servidor, así que no aparece en los logs de
      // petición de Cloud Run ni viaja en el Referer hacia terceros.
      `${base}/activar#${token}`,
    );
    return { ok: true };
  }

  // Datos mínimos para la pantalla de activación (a quién va dirigida).
  async datosActivacion(token: string) {
    const u = await this.buscarPorTokenValido(token);
    return { nombre: u.nombre, correo: u.correo };
  }

  // El cliente define su contraseña con el token; el token queda inutilizado.
  async activar(token: string, password: string) {
    const u = await this.buscarPorTokenValido(token);
    const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
    await this.prisma.usuario.update({
      where: { id: u.id },
      data: {
        passwordHash,
        tokenActivacion: null,
        tokenActivacionExpira: null,
        // Invalida cualquier sesión previa de esta cuenta (F-08).
        tokenVersion: { increment: 1 },
      },
    });
    // Subir tokenVersion mata los access token (15 min) pero no los refresh:
    // sin esto, quien tuviera uno seguiría renovando su sesión después del
    // cambio de contraseña, que es justo lo que se quiere cortar.
    await this.revocarRefreshTokens(u.id);
    return { ok: true };
  }

  private async buscarPorTokenValido(token: string) {
    const u = await this.prisma.usuario.findUnique({
      where: { tokenActivacion: hashToken(token) },
    });
    if (
      !u ||
      !u.tokenActivacionExpira ||
      u.tokenActivacionExpira < new Date()
    ) {
      throw new NotFoundException('Invitación inválida o expirada');
    }
    return u;
  }

  // ── Recuperar contraseña ─────────────────────────────────────────────────
  // Manda el link de recuperación si el correo existe. Responde {ok:true}
  // siempre, exista o no la cuenta — no hay forma de distinguir desde afuera
  // si un correo está registrado (evita enumeración de cuentas).
  async recuperar(correo: string) {
    const u = await this.findByCorreo(correo);
    if (u) {
      const token = randomBytes(32).toString('hex');
      const expira = new Date(
        Date.now() + HORAS_VALIDEZ_RESET * 60 * 60 * 1000,
      );
      await this.prisma.usuario.update({
        where: { id: u.id },
        data: { tokenReset: hashToken(token), tokenResetExpira: expira },
      });
      const base =
        this.config.get<string>('app.frontendUrl') ?? 'http://localhost:3000';
      await this.correos.recuperarPassword(
        u.correo,
        u.nombre,
        // Igual que en activación: el fragmento no llega al servidor (H-01).
        `${base}/restablecer#${token}`,
      );
    }
    return { ok: true };
  }

  // Datos mínimos para la pantalla de restablecer (a quién va dirigida).
  async datosReset(token: string) {
    const u = await this.buscarPorTokenResetValido(token);
    return { nombre: u.nombre, correo: u.correo };
  }

  // El cliente define una contraseña nueva con el token; el token queda inutilizado.
  async restablecer(token: string, password: string) {
    const u = await this.buscarPorTokenResetValido(token);
    const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
    await this.prisma.usuario.update({
      where: { id: u.id },
      data: {
        passwordHash,
        tokenReset: null,
        tokenResetExpira: null,
        // Corta todas las sesiones abiertas: si se restablece la contraseña
        // porque la cuenta estaba comprometida, el token del atacante deja de
        // servir en el acto (F-08).
        tokenVersion: { increment: 1 },
      },
    });
    await this.revocarRefreshTokens(u.id);
    return { ok: true };
  }

  /** Revoca los refresh vivos de un usuario (F-02b, rotación con reuso). */
  private async revocarRefreshTokens(usuarioId: number) {
    await this.prisma.refreshToken.updateMany({
      where: { usuarioId, revocadoEn: null },
      data: { revocadoEn: new Date() },
    });
  }

  private async buscarPorTokenResetValido(token: string) {
    const u = await this.prisma.usuario.findUnique({
      where: { tokenReset: hashToken(token) },
    });
    if (!u || !u.tokenResetExpira || u.tokenResetExpira < new Date()) {
      throw new NotFoundException(
        'El enlace para restablecer la contraseña no es válido o expiró',
      );
    }
    return u;
  }
}
