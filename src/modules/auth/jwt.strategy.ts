import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { PrismaService } from '../../prisma/prisma.service';

export interface JwtPayload {
  sub: number;
  rol: 'ADMIN' | 'EMPRESA';
  clienteSuiteId: number | null;
  nombre: string;
  correo: string;
  /** Versión de sesión: debe coincidir con `Usuario.tokenVersion`. */
  ver: number;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    configService: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    const secret = configService.get<string>('JWT_SECRET');
    if (!secret) {
      throw new Error('JWT_SECRET no está definido');
    }
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: secret,
    });
  }

  /**
   * Antes esto devolvía el payload tal cual, sin tocar la base (F-08). Eso
   * significaba que `rol` y `clienteSuiteId` —el ancla del aislamiento entre
   * clientes— quedaban congelados hasta 24 h: un usuario dado de baja,
   * degradado o movido a otro ClienteSuite conservaba sus permisos, y
   * restablecer la contraseña no cortaba la sesión de quien la hubiera robado.
   *
   * Ahora se consulta el usuario en cada request. Es una query por petición
   * (índice de clave primaria), a cambio de que la autorización sea siempre el
   * estado real y no una foto del momento del login.
   */
  async validate(payload: JwtPayload): Promise<JwtPayload> {
    const usuario = await this.prisma.usuario.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        rol: true,
        clienteSuiteId: true,
        tokenVersion: true,
        nombre: true,
        correo: true,
      },
    });

    // Usuario borrado, o token emitido antes del último cambio de contraseña.
    if (!usuario || usuario.tokenVersion !== payload.ver) {
      throw new UnauthorizedException();
    }

    return {
      sub: usuario.id,
      rol: usuario.rol,
      clienteSuiteId: usuario.clienteSuiteId,
      nombre: usuario.nombre,
      correo: usuario.correo,
      ver: usuario.tokenVersion,
    };
  }
}
