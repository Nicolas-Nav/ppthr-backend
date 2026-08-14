import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { AuthGuard } from '@nestjs/passport';
import { AuthService, esMfaPendiente, type Sesion } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { VerificarMfaDto } from './dto/verificar-mfa.dto';
import {
  COOKIE_CSRF,
  COOKIE_MFA,
  COOKIE_REFRESH,
  borrarCookieMfa,
  borrarCookiesSesion,
  ponerCookieMfa,
  ponerCookiesSesion,
} from './sesion';
import { MINUTOS_VIGENCIA } from './mfa';
import { SinTokenCsrf } from './csrf.guard';
import type { JwtPayload } from './jwt.strategy';
import { CurrentUser } from './decorators/current-user.decorator';

@Controller('auth')
export class AuthController {
  private readonly produccion: boolean;

  constructor(
    private readonly authService: AuthService,
    configService: ConfigService,
  ) {
    this.produccion = configService.get<string>('NODE_ENV') === 'production';
  }

  /**
   * Entrega la sesión en cookies y devuelve en el cuerpo solo lo que el cliente
   * necesita para pintar la interfaz, más el token CSRF.
   *
   * El access token NO va en el cuerpo a propósito: si volviera ahí, el
   * frontend podría guardarlo en localStorage y se perdería todo lo que aporta
   * la cookie HttpOnly.
   */
  private responderConSesion(
    res: Response,
    sesion: Sesion,
    csrfExistente?: string,
  ) {
    // El CSRF se conserva mientras dura la sesión y solo se genera al entrar.
    // Rotarlo en cada renovación no aporta nada —por sí solo no sirve de nada,
    // hace falta la cookie de sesión— y rompe el caso de varias pestañas: si en
    // una se renueva, la otra se queda con el valor viejo en memoria y su
    // siguiente guardado falla con un 403 que el usuario no puede explicarse.
    const csrf = csrfExistente ?? sesion.csrf;
    ponerCookiesSesion(res, this.produccion, {
      acceso: sesion.acceso,
      refresh: sesion.refresh,
      csrf,
    });
    return { usuario: sesion.usuario, csrfToken: csrf };
  }

  // Límite estricto contra fuerza bruta: 10 intentos por minuto por IP.
  @SinTokenCsrf()
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  @Post('login')
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const resultado = await this.authService.login(dto, req.ip);

    if (esMfaPendiente(resultado)) {
      // El desafío va SOLO en cookie HttpOnly: si viajara en el cuerpo, quien
      // se hiciera con el código también podría hacerse con él y no ataría
      // nada (H-10).
      ponerCookieMfa(res, this.produccion, resultado.desafio, MINUTOS_VIGENCIA);
      // 200 y no 201: no se creó ninguna sesión, solo se mandó un código. El
      // cuerpo no dice a qué correo fue — quien inicia sesión ya lo sabe, y
      // así no se confirma la dirección a quien solo probó una contraseña.
      res.status(HttpStatus.OK);
      return { mfaRequerido: true };
    }

    return this.responderConSesion(res, resultado);
  }

  /**
   * Segundo paso del login de una cuenta de administración.
   *
   * 20/min y no menos: el freno real contra adivinar el código es el contador
   * de 5 intentos, que lo mata; este límite es solo contra el ruido. Apretarlo
   * más molesta a varios administradores tras la misma IP de oficina —el
   * throttler cuenta por IP, no por cuenta— sin quitarle nada a un atacante,
   * que además necesita la contraseña para que se emita un código.
   */
  @SinTokenCsrf()
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  @Post('mfa/verificar')
  async verificarMfa(
    @Body() dto: VerificarMfaDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const cookies = (req.cookies ?? {}) as Record<string, string | undefined>;
    const sesion = await this.authService.verificarMfa(
      dto,
      cookies[COOKIE_MFA],
      req.ip,
    );
    // Se retira SOLO al acertar. Borrarla también al fallar dejaría un único
    // intento en vez de los cinco que permite el contador: quien se equivoca
    // al teclear el código se quedaría fuera sin motivo.
    borrarCookieMfa(res, this.produccion);
    return this.responderConSesion(res, sesion);
  }

  /**
   * Renueva el access token con el refresh de la cookie. Es la única ruta que
   * recibe esa cookie (va con `path=/auth`).
   */
  @SinTokenCsrf()
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  @Post('refresh')
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const cookies = (req.cookies ?? {}) as Record<string, string | undefined>;
    try {
      const sesion = await this.authService.refrescar(
        cookies[COOKIE_REFRESH],
        req.ip,
      );
      return this.responderConSesion(res, sesion, cookies[COOKIE_CSRF]);
    } catch (error) {
      // Si el refresh no sirve, se limpian las cookies: si no, el navegador
      // reintentaría con las mismas para siempre.
      borrarCookiesSesion(res, this.produccion);
      throw error;
    }
  }

  @Post('logout')
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const cookies = (req.cookies ?? {}) as Record<string, string | undefined>;
    await this.authService.cerrarSesion(cookies[COOKIE_REFRESH], req.ip);
    borrarCookiesSesion(res, this.produccion);
    return { ok: true };
  }

  /**
   * Quién soy. El frontend ya no puede leer el JWT (es HttpOnly), así que al
   * cargar la página pregunta acá en vez de decodificar un token.
   *
   * Devuelve también el token CSRF, que se toma de la cookie: el cliente no
   * puede leerla cuando el backend está en otro dominio, y sin él no podría
   * hacer ninguna petición de escritura tras recargar.
   */
  @UseGuards(AuthGuard('jwt'))
  @Get('session')
  session(@Req() req: Request, @CurrentUser() user: JwtPayload) {
    const cookies = (req.cookies ?? {}) as Record<string, string | undefined>;
    const csrfToken = cookies[COOKIE_CSRF];
    if (!csrfToken) {
      // Sesión por header Bearer (no navegador): no hay CSRF que devolver.
      return { usuario: aPublico(user), csrfToken: null };
    }
    return { usuario: aPublico(user), csrfToken };
  }
}

function aPublico(user: JwtPayload) {
  if (!user) throw new UnauthorizedException();
  return {
    id: user.sub,
    nombre: user.nombre,
    correo: user.correo,
    rol: user.rol,
    clienteSuiteId: user.clienteSuiteId,
  };
}
