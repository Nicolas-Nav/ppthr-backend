import {
  BadRequestException,
  createParamDecorator,
  type ExecutionContext,
} from '@nestjs/common';
import type { Request } from 'express';

/**
 * Cabecera por la que viajan los tokens de un solo uso (H-01).
 *
 * ── El problema ────────────────────────────────────────────────────────────
 *
 * `urlSegura()` redacta los tokens de los logs *de la aplicación*, pero no
 * puede tocar los de Cloud Run: la plataforma escribe, por cada petición y sin
 * intervención nuestra, una entrada con `httpRequest.requestUrl` conteniendo la
 * URL completa. Con el token en el path, cualquiera con `roles/logging.viewer`
 * —incluidas cuentas de servicio de terceros y cualquier exportación a
 * BigQuery— leía tokens **válidos** y podía restablecer la contraseña de un
 * usuario o activar una cuenta invitada antes que su titular.
 *
 * ── Por qué una cabecera y no un POST con el token en el cuerpo ─────────────
 *
 * El informe proponía convertir los `GET /…/:token` en `POST` con el token en
 * el cuerpo. Funciona, pero obliga a que una lectura se declare como escritura,
 * y hay que hacerlo en siete rutas. Una cabecera consigue lo mismo —Cloud Run
 * registra la URL, el método, el user-agent y la IP; **no** las cabeceras— sin
 * mentir sobre lo que hace cada ruta y con mucho menos cambio.
 *
 * La otra mitad del problema vive en el frontend, y ahí la solución es
 * distinta: el token va en el **fragmento** (`…/restablecer#<token>`), que el
 * navegador nunca manda al servidor. Así tampoco aparece en los logs del
 * frontend ni en el `Referer` hacia terceros.
 */
export const CABECERA_TOKEN = 'x-ppthr-token';

/** Lee el token de la cabecera y falla claro si no viene. */
export const TokenCabecera = createParamDecorator(
  (_datos: unknown, ctx: ExecutionContext): string => {
    const req = ctx.switchToHttp().getRequest<Request>();
    const valor = req.headers[CABECERA_TOKEN];
    const token = Array.isArray(valor) ? valor[0] : valor;
    if (typeof token !== 'string' || token.trim() === '') {
      throw new BadRequestException(`Falta la cabecera ${CABECERA_TOKEN}`);
    }
    return token;
  },
);
