/**
 * Redacta las credenciales que viajan en el path antes de escribir la URL en
 * un log.
 *
 * Varias rutas llevan un token de un solo uso en la propia URL, así que el
 * interceptor de acceso y el filtro de errores los estaban dejando en texto
 * plano en Cloud Logging (hallazgo F-01 del análisis de seguridad):
 *
 *   GET /usuarios/reset/<token>        → toma de control de la cuenta (1 h)
 *   GET /usuarios/activacion/<token>   → activación de cuenta (7 días)
 *   GET /encuestas/<token>             → ficha de la empresa y su informe
 *
 * El `tokenContinuacion` del diagnóstico además no caduca, así que un log
 * viejo seguía siendo una credencial válida.
 */
const SEGMENTO_SENSIBLE =
  /\/(reset|activacion|activar|restablecer|encuestas)\/[^/?#]+/g;

export function urlSegura(url: string): string {
  return url.replace(SEGMENTO_SENSIBLE, (_m, recurso: string) => {
    return `/${recurso}/[REDACTADO]`;
  });
}
