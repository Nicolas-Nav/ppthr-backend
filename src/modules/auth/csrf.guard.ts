import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { COOKIE_CSRF } from './sesion';

/** Marca una ruta como exenta de CSRF por completo. */
export const SIN_CSRF = 'sinCsrf';

/**
 * Exime del token CSRF pero **no** de la comprobación de origen.
 *
 * Lo llevan las rutas de `/auth` que se usan ANTES de tener sesión: `login`,
 * `mfa/verificar` y `refresh`. En todas, el cliente no puede tener el token:
 * solo se obtiene del cuerpo de `login` o de `GET /auth/session`, y esta
 * última exige un access token vivo. Leer la cookie tampoco sirve: en
 * producción es de otro dominio.
 *
 * Sin esto queda un fallo desagradable y difícil de atribuir: al cerrar sesión
 * o al vencer, el navegador conserva la cookie `ppthr_csrf`; el guard la ve,
 * exige la cabecera, el cliente no la tiene todavía y **el login responde 403**.
 * Es decir, quien cierra sesión no puede volver a entrar. Apareció probando el
 * login en un navegador de verdad — con supertest no sale, porque cada test
 * arranca sin cookies previas.
 *
 * No se pierde nada: en estas rutas no hay sesión que un tercero pueda abusar,
 * que es de lo que protege el CSRF.
 *
 * La barrera de origen sigue activa y basta acá: un `fetch` o un formulario
 * lanzados desde otro sitio llevan `Origin`, y el navegador no deja
 * falsificarlo.
 */
export const SIN_TOKEN_CSRF = 'sinTokenCsrf';

/** Métodos que no cambian estado: no necesitan comprobación. */
const SEGUROS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Protección CSRF (F-02b).
 *
 * Antes no hacía falta: la sesión iba en un header `Authorization` que el
 * navegador nunca añade solo, así que un formulario desde otro sitio no
 * llevaba credenciales. Al pasar la sesión a cookies eso cambia — el navegador
 * SÍ las manda solo — y en producción, además, la cookie es `SameSite=None`
 * porque el frontend y el backend están en dominios distintos de Cloud Run.
 * Sin esta comprobación, cualquier página podría hacer que el navegador de un
 * cliente con sesión abierta ejecutara acciones en su nombre.
 *
 * Dos barreras independientes:
 *
 * 1. **Origen.** `Origin` lo pone el navegador y una página no puede
 *    falsificarlo. Si viene y no está en la lista de CORS, se rechaza. Esto
 *    solo cubre peticiones con origen declarado.
 * 2. **Token.** El valor de la cookie `ppthr_csrf` tiene que coincidir con la
 *    cabecera `X-CSRF-Token`. El cliente conoce ese valor porque se lo devuelve
 *    el cuerpo de `/auth/login` y `/auth/session`, y un atacante no puede
 *    leerlo: CORS le impide leer la respuesta, y la cookie es de otro dominio.
 *
 * Se exige el token siempre que haya cookie de CSRF. Una petición sin cookie
 * alguna no es un riesgo de CSRF —no hay sesión que abusar— y ahí decide el
 * guard de autenticación, no este.
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  private readonly origenesPermitidos: string[];

  constructor(
    private readonly reflector: Reflector,
    configService: ConfigService,
  ) {
    this.origenesPermitidos =
      configService.get<string[]>('app.corsOrigin') ?? [];
  }

  canActivate(context: ExecutionContext): boolean {
    if (
      this.reflector.getAllAndOverride<boolean>(SIN_CSRF, [
        context.getHandler(),
        context.getClass(),
      ])
    ) {
      return true;
    }

    const req = context.switchToHttp().getRequest<Request>();
    if (SEGUROS.has(req.method)) return true;

    const origen = req.headers.origin;
    if (origen && !this.origenesPermitidos.includes(origen)) {
      throw new ForbiddenException('Origen no permitido');
    }

    if (
      this.reflector.getAllAndOverride<boolean>(SIN_TOKEN_CSRF, [
        context.getHandler(),
        context.getClass(),
      ])
    ) {
      return true;
    }

    const cookies = (req.cookies ?? {}) as Record<string, string | undefined>;
    const enCookie = cookies[COOKIE_CSRF];
    // Sin cookie de CSRF no hay sesión por cookie que proteger.
    if (!enCookie) return true;

    const enCabecera = req.headers['x-csrf-token'];
    if (typeof enCabecera !== 'string' || enCabecera !== enCookie) {
      throw new ForbiddenException('Token CSRF inválido o ausente');
    }
    return true;
  }
}

/** Decoradores para marcar las excepciones descritas arriba. */
export const SinCsrf = () => SetMetadata(SIN_CSRF, true);
export const SinTokenCsrf = () => SetMetadata(SIN_TOKEN_CSRF, true);
