// Piezas compartidas por los 3 renderers (colores de marca, contexto de
// empresa, helpers de assets y fecha, contacto). Se separaron de los renderers
// para no repetirlas.
import { existsSync } from 'fs';
import { join } from 'path';

export const NAVY = '#13243F';
export const MINT = '#00C896';
export const GREEN = '#0B7A5E';
export const RED = '#B0322B';
export const AMBER = '#9C6A12';
export const GRAY = '#5B6B85';
export const LINE = '#D9DEE6';
export const ICE = '#F2F5F9';
export const MINTBG = '#D6F3E6';
export const AMBERBG = '#FBEFD6';
export const REDBG = '#F8DAD7';

export const CONTACTO_PPTHR =
  'Patricio Pinto Troncoso · patricio.pinto@ppthr.cl · +56 9 6333 8816 · ppthr.cl';

export interface EmpresaContexto {
  razonSocial: string;
  tamano: string;
  sector: string;
  rubro: string;
}

// Imágenes fijas del informe (foto del fundador, línea de tiempo de trayectoria).
// Este archivo vive en renderers/, así que sube un nivel para llegar a assets/.
// En prod viven en dist (nest-cli las copia); en dev se resuelven desde src.
/**
 * Los únicos assets que existen. Tipo cerrado y no `string` a propósito: hace
 * imposible por construcción que llegue acá una ruta venida de fuera, que es
 * lo que convertiría este `join` en un path traversal.
 */
export type NombreAsset =
  'patricio.png' | 'trayectoria.png' | 'logo.png' | 'smart.png';

export function assetPath(nombre: NombreAsset): string {
  const enDist = join(__dirname, '..', 'assets', nombre);
  // Para eslint el argumento no es literal, pero `NombreAsset` lo restringe a
  // cuatro constantes: no hay entrada de usuario que pueda llegar hasta acá.
  // eslint-disable-next-line security/detect-non-literal-fs-filename
  if (existsSync(enDist)) return enDist;
  return join(process.cwd(), 'src', 'modules', 'informes', 'assets', nombre);
}

export function formatearFecha(fecha: Date): string {
  return fecha.toLocaleDateString('es-CL', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}
