import request from 'supertest';
import type { Response } from 'supertest';
import type { App } from 'supertest/types';

/**
 * Utilidades para los specs que hacen login por HTTP.
 *
 * Desde F-02b el access token ya no viene en el cuerpo de la respuesta: va en
 * una cookie HttpOnly, precisamente para que nadie —tampoco un script en la
 * página— pueda leerlo. Los tests que necesitan una sesión la toman de la
 * cabecera Set-Cookie, que es lo que haría el navegador.
 */
/** Las cookies que puso la respuesta. `res.headers` es `any` en supertest. */
export function cookiesDe(res: Response): string[] {
  const crudas = (res.headers as Record<string, unknown>)['set-cookie'];
  if (Array.isArray(crudas)) return crudas as string[];
  return typeof crudas === 'string' ? [crudas] : [];
}

/** Una cookie concreta, entera (con sus atributos). */
export function cookieLlamada(
  res: Response,
  nombre: string,
): string | undefined {
  return cookiesDe(res).find((c) => c.startsWith(`${nombre}=`));
}

/** Solo el valor, sin atributos. */
export function valorDeCookie(
  res: Response,
  nombre: string,
): string | undefined {
  return cookieLlamada(res, nombre)?.split(';')[0].split('=')[1];
}

export function cookieDeSesion(res: Response): string {
  const cookie = cookieLlamada(res, 'ppthr_sesion');
  if (!cookie) {
    throw new Error('La respuesta del login no trae la cookie de sesión');
  }
  return cookie;
}

/** El token CSRF que hay que devolver en X-CSRF-Token al escribir. */
export function csrfDe(res: Response): string {
  return (res.body as { csrfToken: string }).csrfToken;
}

/**
 * Login completo de una cuenta ADMIN: contraseña + código del correo.
 *
 * Desde el MFA, `POST /auth/login` con un ADMIN responde 200 `{mfaRequerido}` y
 * no abre sesión. Los specs que necesitan una sesión de administración por HTTP
 * tienen que dar el segundo paso, y el código solo existe en el correo — acá se
 * lee del mock de CorreosService, igual que haría la persona al abrir su buzón.
 */
export async function loginAdminConMfa(
  servidor: App,
  codigoMock: { mock: { calls: unknown[][] } },
  correo: string,
  password: string,
): Promise<Response> {
  const paso1 = await request(servidor)
    .post('/auth/login')
    .send({ correo, password })
    .expect(200);

  // Desde H-10 el 2.o paso exige la cookie del desafio emitida en el 1.o.
  const desafio = cookieLlamada(paso1, 'ppthr_mfa');
  if (!desafio) throw new Error('El login no entrego la cookie del desafio');

  const llamadas = codigoMock.mock.calls;
  const ultima = llamadas[llamadas.length - 1];
  if (!ultima) throw new Error('No se envió el código MFA');
  const codigo = ultima[2];
  if (typeof codigo !== 'string') throw new Error('El código no es texto');

  return request(servidor)
    .post('/auth/mfa/verificar')
    .set('Cookie', desafio)
    .send({ correo, codigo })
    .expect(201);
}
