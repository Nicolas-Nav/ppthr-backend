import type { CookieOptions, Response } from 'express';

/**
 * Nombres y forma de las cookies de sesión (F-02b).
 *
 * Por qué cookies y no localStorage: el JWT en localStorage lo puede leer
 * cualquier script que llegue a ejecutarse en la página, así que un solo XSS
 * basta para llevarse la sesión entera. Una cookie `HttpOnly` no es legible
 * desde JavaScript, así que ese mismo XSS ya no puede exfiltrarla.
 */
/**
 * El prefijo `__Host-` no es decorativo: el navegador RECHAZA una cookie con ese
 * nombre si no viene con `Secure`, `Path=/` y sin `Domain`. La garantía deja de
 * depender de que nadie se equivoque al escribir las opciones.
 *
 * Hoy el riesgo es teórico porque `run.app` está en la Public Suffix List y un
 * servicio hermano no puede escribir cookies para el backend. Deja de serlo en
 * cuanto se activen `app.ppthr.cl` y `api.ppthr.cl` (las variables ya están en
 * terraform.tfvars, esperando el DNS): desde ahí, un XSS en cualquier subdominio
 * de ppthr.cl podría fijar cookies en `.ppthr.cl` y hacer cookie tossing contra
 * la de CSRF. Por eso va ANTES del mapeo de dominios, no después (H-14).
 *
 * En local no se usa: `__Host-` exige HTTPS y el desarrollo va por http.
 */
const PREFIJO = process.env.NODE_ENV === 'production' ? '__Host-' : '';

export const COOKIE_ACCESO = `${PREFIJO}ppthr_sesion`;
export const COOKIE_REFRESH = `${PREFIJO}ppthr_refresh`;
/** No es HttpOnly a propósito: el navegador la manda sola y el servidor la lee. */
export const COOKIE_CSRF = `${PREFIJO}ppthr_csrf`;
/** Liga el paso 1 del login (contraseña) con el 2 (código del correo). */
export const COOKIE_MFA = `${PREFIJO}ppthr_mfa`;

/** El access token es corto porque no se puede revocar de golpe: se deja vencer. */
export const MINUTOS_ACCESO = 15;
/** El refresh sí vive en la BD y se puede revocar, por eso puede durar más. */
export const DIAS_REFRESH = 7;

/**
 * `SameSite` depende de dónde vive cada cosa.
 *
 * En producción el frontend y el backend son dos servicios de Cloud Run con
 * dominios distintos (`ppthr-frontend-….run.app` y `ppthr-backend-….run.app`),
 * así que toda llamada a la API es *cross-site* y el navegador solo manda la
 * cookie con `SameSite=None; Secure`. Eso es justo lo que abre la puerta al
 * CSRF, y por eso la comprobación de `Origin` + token CSRF de `csrf.guard.ts`
 * no es un extra: es lo que sostiene la seguridad de este esquema.
 *
 * En local todo pasa por el rewrite de Next (mismo origen) y va `Lax`, que es
 * más estricto y no necesita HTTPS.
 */
function opcionesBase(produccion: boolean): CookieOptions {
  return {
    httpOnly: true,
    secure: produccion,
    sameSite: produccion ? 'none' : 'lax',
    path: '/',
  };
}

export function ponerCookiesSesion(
  res: Response,
  produccion: boolean,
  valores: { acceso: string; refresh: string; csrf: string },
): void {
  const base = opcionesBase(produccion);

  res.cookie(COOKIE_ACCESO, valores.acceso, {
    ...base,
    maxAge: MINUTOS_ACCESO * 60 * 1000,
  });
  // Path `/` y no `/auth`, aunque acotarlo sonara mejor: el cliente no siempre
  // llama al backend en la raíz. En local pasa por el rewrite de Next y la URL
  // es `/api/auth/refresh`, que NO casa con `Path=/auth`, así que el navegador
  // no mandaba la cookie y la renovación fallaba siempre con 401. Se detectó
  // probando el login en un navegador de verdad; con supertest no aparece,
  // porque ahí las cookies se adjuntan a mano y el path no se comprueba.
  res.cookie(COOKIE_REFRESH, valores.refresh, {
    ...base,
    maxAge: DIAS_REFRESH * 24 * 60 * 60 * 1000,
  });
  // Legible por el cliente: el frontend la reenvía en la cabecera X-CSRF-Token
  // y el servidor comprueba que ambas coincidan.
  res.cookie(COOKIE_CSRF, valores.csrf, {
    ...base,
    httpOnly: false,
    maxAge: DIAS_REFRESH * 24 * 60 * 60 * 1000,
  });
}

export function borrarCookiesSesion(res: Response, produccion: boolean): void {
  const base = opcionesBase(produccion);
  res.clearCookie(COOKIE_ACCESO, base);
  res.clearCookie(COOKIE_REFRESH, base);
  res.clearCookie(COOKIE_CSRF, { ...base, httpOnly: false });
}

/**
 * Cookie del desafío MFA (H-10). Vive lo mismo que el código —10 minutos— y se
 * borra al canjearlo o al fallar: no tiene por qué sobrevivir al intento.
 */
export function ponerCookieMfa(
  res: Response,
  produccion: boolean,
  desafio: string,
  minutos: number,
): void {
  res.cookie(COOKIE_MFA, desafio, {
    ...opcionesBase(produccion),
    maxAge: minutos * 60 * 1000,
  });
}

export function borrarCookieMfa(res: Response, produccion: boolean): void {
  res.clearCookie(COOKIE_MFA, opcionesBase(produccion));
}
