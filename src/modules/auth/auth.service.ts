import {
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes } from 'crypto';
import * as bcrypt from 'bcrypt';
import type { AccionAuditoria, Usuario } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditoriaService } from '../../common/audit/auditoria.service';
import { UsuariosService } from '../usuarios/usuarios.service';
import { CorreosService } from '../correos/correos.service';
import { LoginDto } from './dto/login.dto';
import { VerificarMfaDto } from './dto/verificar-mfa.dto';
import { DIAS_REFRESH, MINUTOS_ACCESO } from './sesion';
import {
  MAX_INTENTOS,
  MINUTOS_VIGENCIA,
  generarCodigo,
  hashearCodigo,
  vencimiento,
} from './mfa';

/** Datos de sesión que sí puede ver el cliente (nada sensible). */
export interface SesionPublica {
  id: number;
  nombre: string;
  correo: string;
  rol: 'ADMIN' | 'EMPRESA';
  clienteSuiteId: number | null;
}

export interface Sesion {
  acceso: string;
  refresh: string;
  csrf: string;
  usuario: SesionPublica;
}

/** El login de un ADMIN no abre sesión: manda un código y pide el 2º paso. */
export interface MfaPendiente {
  mfaRequerido: true;
  /** Va a una cookie HttpOnly; nunca al cuerpo de la respuesta. */
  desafio: string;
}

export function esMfaPendiente(r: Sesion | MfaPendiente): r is MfaPendiente {
  return 'mfaRequerido' in r;
}

/** Igual que los tokens de activación: en la BD va el hash, nunca el valor. */
function hashear(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

// Mismo mensaje para todos los fallos: no se revela si el correo existe, si la
// cuenta está pendiente de activación o si la contraseña es incorrecta.
const CREDENCIALES_INVALIDAS = 'Correo o contraseña incorrectos';
// Mismo texto para código incorrecto, vencido, inexistente o agotado.
const CODIGO_INVALIDO = 'El código no es válido o ya venció';

/**
 * Bloqueo por cuenta (H-02).
 *
 * El throttler de la aplicación cuenta por IP y vive en la MEMORIA de cada
 * instancia: con hasta 4 instancias en Cloud Run, el límite de 10 intentos por
 * minuto del login son en realidad hasta 40, y el contador se reinicia cada vez
 * que la plataforma escala a cero. Un atacante repartido entre varias IP lo
 * esquiva del todo.
 *
 * Esto cuenta contra la CUENTA y vive en la base, así que no depende ni de la
 * instancia ni de la IP. 10 intentos es holgado para alguien que no se acuerda
 * de su contraseña; 15 minutos es suficiente para que probar a ciegas deje de
 * ser viable sin dejar a nadie fuera por el resto del día.
 */
const MAX_INTENTOS_LOGIN = 10;
const MINUTOS_BLOQUEO = 15;

@Injectable()
export class AuthService {
  /**
   * Hash señuelo contra el que se compara cuando el usuario no existe o aún no
   * tiene contraseña.
   *
   * Sin esto, `bcrypt.compare` solo corría si la cuenta existía: un correo
   * registrado tardaba ~100 ms y uno inexistente ~5 ms, diferencia medible
   * desde fuera aun con el rate limit. Junto con el mensaje distinto de
   * "cuenta no activada", permitía enumerar correos con cuenta en PPT HR —y
   * peor, identificar los pendientes de activar, que son el blanco ideal de un
   * phishing "activa tu cuenta" porque la víctima está esperando ese correo
   * (hallazgo F-09).
   *
   * Se genera al arrancar, con el mismo coste que un hash real.
   */
  private readonly hashSenuelo = bcrypt.hashSync(
    randomBytes(32).toString('hex'),
    12,
  );

  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly usuariosService: UsuariosService,
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
    private readonly correosService: CorreosService,
    private readonly auditoria: AuditoriaService,
  ) {}

  /**
   * Deja rastro de un evento de sesión en `registro_auditoria` (H-09).
   *
   * Antes todo esto vivía solo en el log de texto de Nest: no era evidencia
   * consultable, no tenía la misma retención y no se podía cruzar con el resto
   * de accesos. La Ley 21.719 pide poder acreditar quién accedió a qué.
   */
  private rastro(
    accion: AccionAuditoria,
    usuarioId: number | null,
    ip?: string,
  ): void {
    // Sin await: la auditoría no debe retrasar ni hacer fallar un login. El
    // servicio ya traga y registra sus propios errores.
    void this.auditoria.registrar({
      usuarioId,
      clienteSuiteId: null,
      accion,
      recurso: 'sesiones',
      ip,
    });
  }

  async login(dto: LoginDto, ip?: string): Promise<Sesion | MfaPendiente> {
    const usuario = await this.usuariosService.findByCorreo(dto.correo);

    // Cuenta bloqueada: mismo mensaje y mismo código que una contraseña
    // incorrecta. Decir "tu cuenta está bloqueada" confirmaría que el correo
    // existe, que es justo lo que evita el hash señuelo de más abajo.
    if (usuario?.bloqueadoHasta && usuario.bloqueadoHasta > new Date()) {
      this.rastro('LOGIN_FALLIDO', usuario.id, ip);
      throw new UnauthorizedException(CREDENCIALES_INVALIDAS);
    }

    // Se compara SIEMPRE, exista o no la cuenta y tenga o no contraseña: el
    // coste de CPU —y por tanto el tiempo de respuesta— es el mismo.
    const hash = usuario?.passwordHash ?? this.hashSenuelo;
    const passwordValido = await this.usuariosService.validarPassword(
      dto.password,
      hash,
    );

    if (!usuario || !usuario.passwordHash || !passwordValido) {
      // usuarioId puede ser null (correo inexistente): igual interesa la IP,
      // que es lo que permite ver un patrón de fuerza bruta.
      this.rastro('LOGIN_FALLIDO', usuario?.id ?? null, ip);
      if (usuario) await this.contarFalloLogin(usuario);
      throw new UnauthorizedException(CREDENCIALES_INVALIDAS);
    }

    // Entró bien: se limpia el contador para que los fallos sueltos de días
    // distintos no se sumen hasta bloquear a alguien que sí sabe su contraseña.
    if (usuario.intentosLogin > 0 || usuario.bloqueadoHasta) {
      await this.prisma.usuario.update({
        where: { id: usuario.id },
        data: { intentosLogin: 0, bloqueadoHasta: null },
      });
    }

    // El rol ADMIN ve los datos de contacto y los diagnósticos de TODAS las
    // empresas: es el único objetivo que vale la pena atacar, así que no basta
    // la contraseña. Las cuentas EMPRESA entran de una vez — sumarles fricción
    // no protege nada que no proteja ya el aislamiento por clienteSuiteId.
    if (usuario.rol === 'ADMIN') {
      const desafio = await this.emitirCodigoMfa(usuario);
      this.rastro('MFA_EMITIDO', usuario.id, ip);
      return { mfaRequerido: true, desafio };
    }

    this.rastro('LOGIN_OK', usuario.id, ip);
    return this.crearSesion(usuario);
  }

  /**
   * Suma un fallo y bloquea la cuenta al llegar al tope (H-02).
   *
   * El contador se reinicia junto con el bloqueo: al vencer los 15 minutos la
   * persona vuelve a tener sus 10 intentos, en vez de quedar a uno del bloqueo
   * para siempre.
   */
  private async contarFalloLogin(usuario: Usuario): Promise<void> {
    const intentos = usuario.intentosLogin + 1;
    const bloquear = intentos >= MAX_INTENTOS_LOGIN;
    await this.prisma.usuario.update({
      where: { id: usuario.id },
      data: bloquear
        ? {
            intentosLogin: 0,
            bloqueadoHasta: new Date(Date.now() + MINUTOS_BLOQUEO * 60 * 1000),
          }
        : { intentosLogin: intentos },
    });
    if (bloquear) {
      this.logger.warn(
        `Cuenta ${usuario.id} bloqueada ${MINUTOS_BLOQUEO} min tras ${MAX_INTENTOS_LOGIN} intentos fallidos.`,
      );
    }
  }

  /**
   * Genera el código, lo guarda hasheado, lo manda por correo y devuelve el
   * **desafío** que liga este paso con el siguiente (H-10).
   *
   * El desafío viaja en una cookie HttpOnly y nunca en el cuerpo: es lo que
   * demuestra que quien canjea el código es el mismo navegador que superó la
   * contraseña. Sin él, a quien se le filtrara el código —un buzón
   * comprometido, un reenvío, el escáner de correo de la empresa— le bastaba
   * eso para abrir una sesión ADMIN sin saber la contraseña.
   */
  private async emitirCodigoMfa(usuario: Usuario): Promise<string> {
    const codigo = generarCodigo();
    const desafio = randomBytes(32).toString('hex');
    await this.prisma.usuario.update({
      where: { id: usuario.id },
      data: {
        mfaCodigoHash: hashearCodigo(codigo),
        mfaDesafioHash: hashear(desafio),
        mfaCodigoExpira: vencimiento(),
        // Se reinicia con cada código: el contador limita los intentos contra
        // UN código, no contra la cuenta.
        mfaIntentos: 0,
      },
    });
    try {
      await this.correosService.codigoAcceso(
        usuario.correo,
        usuario.nombre,
        codigo,
        MINUTOS_VIGENCIA,
      );
    } catch (error) {
      // Si el correo no sale, el código es inútil: nadie puede completar el
      // acceso. Se responde 503 y no 500 —el fallo es de un servicio externo,
      // no un bug— y sobre todo se registra, porque un SMTP caído deja a TODA
      // la administración fuera y desde fuera se ve como "el login no anda".
      this.logger.error(
        `No se pudo enviar el código MFA al usuario ${usuario.id}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      throw new ServiceUnavailableException(
        'No pudimos enviar el código a tu correo. Inténtalo de nuevo en unos minutos.',
      );
    }
    return desafio;
  }

  /**
   * Segundo paso: canjea el código por una sesión.
   *
   * Todos los fallos responden igual (401 con el mismo texto) para no revelar
   * si el correo existe, si hay un código pendiente o si venció.
   */
  async verificarMfa(
    dto: VerificarMfaDto,
    desafio: string | undefined,
    ip?: string,
  ): Promise<Sesion> {
    const usuario = await this.usuariosService.findByCorreo(dto.correo);

    if (
      !usuario ||
      usuario.rol !== 'ADMIN' ||
      !usuario.mfaCodigoHash ||
      !usuario.mfaCodigoExpira ||
      usuario.mfaCodigoExpira < new Date() ||
      usuario.mfaIntentos >= MAX_INTENTOS ||
      // El navegador tiene que traer el desafío del paso 1 (H-10). Va junto al
      // resto de comprobaciones para que el fallo sea indistinguible: quien
      // pruebe códigos no debe poder deducir si acertó el correo.
      !usuario.mfaDesafioHash ||
      !desafio ||
      hashear(desafio) !== usuario.mfaDesafioHash
    ) {
      this.rastro('MFA_FALLIDO', usuario?.id ?? null, ip);
      throw new UnauthorizedException(CODIGO_INVALIDO);
    }

    if (usuario.mfaCodigoHash !== hashearCodigo(dto.codigo)) {
      // Contar el fallo es lo que impide probar los 10^6 códigos a ciegas: a
      // los 5 intentos el código queda muerto y hay que pedir otro (que llega
      // al correo del titular, así que el intruso no lo ve).
      await this.prisma.usuario.update({
        where: { id: usuario.id },
        data: { mfaIntentos: { increment: 1 } },
      });
      this.rastro('MFA_FALLIDO', usuario.id, ip);
      throw new UnauthorizedException(CODIGO_INVALIDO);
    }

    // Un solo uso: se consume antes de emitir la sesión.
    await this.prisma.usuario.update({
      where: { id: usuario.id },
      data: {
        mfaCodigoHash: null,
        mfaDesafioHash: null,
        mfaCodigoExpira: null,
        mfaIntentos: 0,
      },
    });

    this.rastro('LOGIN_OK', usuario.id, ip);
    return this.crearSesion(usuario);
  }

  /**
   * Emite una sesión nueva: access token corto (JWT) + refresh rotativo + token
   * CSRF. El controller los pone en cookies; el cuerpo de la respuesta solo
   * lleva los datos públicos del usuario y el CSRF.
   */
  async crearSesion(usuario: Usuario): Promise<Sesion> {
    const acceso = this.jwtService.sign(
      {
        sub: usuario.id,
        rol: usuario.rol,
        clienteSuiteId: usuario.clienteSuiteId,
        nombre: usuario.nombre,
        correo: usuario.correo,
        // Versión de sesión: JwtStrategy la valida contra la BD en cada request.
        ver: usuario.tokenVersion,
      },
      { expiresIn: `${MINUTOS_ACCESO}m` },
    );

    const refresh = randomBytes(32).toString('hex');
    await this.prisma.refreshToken.create({
      data: {
        tokenHash: hashear(refresh),
        usuarioId: usuario.id,
        expiraEn: new Date(Date.now() + DIAS_REFRESH * 24 * 60 * 60 * 1000),
      },
    });

    return {
      acceso,
      refresh,
      csrf: randomBytes(32).toString('hex'),
      usuario: {
        id: usuario.id,
        nombre: usuario.nombre,
        correo: usuario.correo,
        rol: usuario.rol,
        clienteSuiteId: usuario.clienteSuiteId,
      },
    };
  }

  /**
   * Rota el refresh token: revoca el que llega y emite uno nuevo.
   *
   * Detección de reuso. Si llega un token que YA estaba revocado, es que dos
   * partes distintas tienen el mismo refresh: o el usuario legítimo o un
   * atacante lo copió. No hay forma de saber cuál es cuál, así que se revoca
   * la familia completa del usuario y ambos tienen que volver a entrar con
   * contraseña. Es molesto una vez y cierra el robo; lo contrario deja al
   * atacante renovando su sesión indefinidamente.
   */
  async refrescar(token: string | undefined, ip?: string): Promise<Sesion> {
    if (!token) throw new UnauthorizedException();

    const guardado = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashear(token) },
      include: { usuario: true },
    });

    if (!guardado) throw new UnauthorizedException();

    if (guardado.revocadoEn) {
      this.logger.warn(
        `Refresh token reutilizado (usuario ${guardado.usuarioId}): se revocan todas sus sesiones.`,
      );
      // La señal más importante del sistema: alguien tiene un refresh que ya se
      // usó, o sea que se filtró. Va a la tabla de auditoría para poder alertar
      // sobre ella, no solo al log de texto.
      this.rastro('REFRESH_REUSADO', guardado.usuarioId, ip);
      await this.revocarTodas(guardado.usuarioId);
      throw new UnauthorizedException();
    }

    if (guardado.expiraEn < new Date()) throw new UnauthorizedException();

    // No hace falta comprobar `tokenVersion` acá: al cambiar la contraseña se
    // revocan los refresh del usuario en el mismo sitio donde se incrementa
    // (usuarios.service), así que un refresh vivo ya implica versión vigente.

    const sesion = await this.crearSesion(guardado.usuario);
    await this.prisma.refreshToken.update({
      where: { id: guardado.id },
      data: {
        revocadoEn: new Date(),
        reemplazadoPor: hashear(sesion.refresh),
      },
    });
    return sesion;
  }

  /** Cierre de sesión: revoca el refresh concreto que traía el navegador. */
  async cerrarSesion(token: string | undefined, ip?: string): Promise<void> {
    if (!token) return;
    const guardado = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashear(token) },
      select: { id: true, usuarioId: true, revocadoEn: true },
    });
    if (!guardado || guardado.revocadoEn) return;
    await this.prisma.refreshToken.update({
      where: { id: guardado.id },
      data: { revocadoEn: new Date() },
    });
    this.rastro('SESION_CERRADA', guardado.usuarioId, ip);
  }

  async revocarTodas(usuarioId: number): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { usuarioId, revocadoEn: null },
      data: { revocadoEn: new Date() },
    });
  }
}
