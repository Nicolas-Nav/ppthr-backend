import { createHash, randomInt } from 'crypto';

/**
 * Segundo factor por código de correo, obligatorio para el rol ADMIN.
 *
 * Una cuenta ADMIN ve los datos de contacto y los diagnósticos de TODAS las
 * empresas, así que es el único objetivo que de verdad vale la pena atacar. Con
 * solo contraseña, una filtrada o adivinada entrega el panel completo.
 *
 * Se eligió correo y no TOTP: no hay que enrolar nada ni guardar códigos de
 * respaldo, y el buzón ya está en uso para invitaciones y recuperación de
 * contraseña. Es más débil que TOTP —quien controle el correo pasa el
 * segundo factor— pero eso ya era cierto antes vía "recuperar contraseña", así
 * que no abre una puerta nueva; sí cierra la de una contraseña filtrada.
 */

/** Suficientemente corto para teclearlo, y con los intentos limitados a 5. */
export const LARGO_CODIGO = 6;
export const MINUTOS_VIGENCIA = 10;
export const MAX_INTENTOS = 5;

/**
 * Código numérico de 6 dígitos.
 *
 * Con `randomInt` (CSPRNG) y no `Math.random()`, que es predecible: si alguien
 * observa un par de códigos podría calcular la secuencia y adelantarse al del
 * siguiente ADMIN.
 */
export function generarCodigo(): string {
  return String(randomInt(0, 10 ** LARGO_CODIGO)).padStart(LARGO_CODIGO, '0');
}

/**
 * En la BD va el hash, igual que los tokens de activación (F-01b): quien
 * consiga leer la tabla no puede completar el segundo factor con lo que ve.
 */
export function hashearCodigo(codigo: string): string {
  return createHash('sha256').update(codigo).digest('hex');
}

export function vencimiento(): Date {
  return new Date(Date.now() + MINUTOS_VIGENCIA * 60 * 1000);
}
