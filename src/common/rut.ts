/**
 * RUT chileno: validación del dígito verificador (módulo 11) y normalización
 * a un formato único.
 *
 * Vive acá y no en el DTO porque lo usan tres cosas distintas: el decorador
 * `@RutValido`, el servicio que normaliza antes de guardar, y los scripts de
 * limpieza de datos. El equivalente del frontend está en
 * `ppthr-frontend/src/components/diagnostico/FormularioEmpresa.tsx` — mantener
 * los dos en sync.
 */

/** Deja solo cuerpo + DV, en mayúscula: "15.359.991-2" -> "153599912". */
export function limpiarRut(rut: string): string {
  return rut.replace(/[.\-\s]/g, '').toUpperCase();
}

/** Calcula el DV que le corresponde al cuerpo (módulo 11). */
export function digitoVerificador(cuerpo: string): string {
  let suma = 0;
  let mult = 2;
  for (let i = cuerpo.length - 1; i >= 0; i--) {
    suma += Number(cuerpo[i]) * mult;
    mult = mult === 7 ? 2 : mult + 1;
  }
  const resto = 11 - (suma % 11);
  if (resto === 11) return '0';
  if (resto === 10) return 'K';
  return String(resto);
}

/** ¿Formato correcto (7-8 dígitos + DV) y DV que calza? */
export function rutEsValido(rut: string): boolean {
  const limpio = limpiarRut(rut);
  if (!/^\d{7,8}[0-9K]$/.test(limpio)) return false;
  return limpio.slice(-1) === digitoVerificador(limpio.slice(0, -1));
}

/**
 * Formato único para guardar: "15.359.991-2". Sin esto conviven "153599912" y
 * "15.359.991-2" como si fueran empresas distintas, que es justo lo que pasó
 * en producción. Si el RUT no es válido lo devuelve tal cual (el decorador es
 * el que corta esos casos; esto no debe romper un dato ya guardado).
 */
export function normalizarRut(rut: string): string {
  if (!rutEsValido(rut)) return rut.trim();
  const limpio = limpiarRut(rut);
  const cuerpo = limpio.slice(0, -1);
  const dv = limpio.slice(-1);
  // El patrón del separador de miles lleva un cuantificador anidado, pero acá
  // no hay ReDoS: `rutEsValido()` ya cortó arriba, así que `cuerpo` son 8
  // dígitos como mucho.
  // eslint-disable-next-line security/detect-unsafe-regex
  return `${cuerpo.replace(/\B(?=(\d{3})+(?!\d))/g, '.')}-${dv}`;
}
