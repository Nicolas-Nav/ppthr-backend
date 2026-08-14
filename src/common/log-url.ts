/**
 * Redacta de la URL cualquier cosa que parezca una credencial antes de
 * escribirla en un log.
 *
 * ── Historia, porque explica la forma actual ──────────────────────────────
 *
 * Al principio varias rutas llevaban el token en el propio path
 * (`/usuarios/reset/<token>`, `/encuestas/<token>`) y esto redactaba el
 * segmento que venía después de una lista de palabras conocidas (F-01).
 *
 * Con H-01 los tokens salieron de la URL: ahora viajan en la cabecera
 * `x-ppthr-token` y las rutas son estáticas (`/usuarios/reset`,
 * `/encuestas/diagnostico/progreso`). Aquella lista pasó a estorbar: escribía
 * `GET /encuestas/[REDACTADO]/progreso` tapando la palabra «diagnostico» como
 * si fuera un secreto, con lo que el log dejaba de decir qué ruta se llamó.
 *
 * ── Cómo funciona ahora ───────────────────────────────────────────────────
 *
 * Se redacta por la FORMA del valor, no por dónde aparece: un segmento de
 * ruta o un valor de query que parezca un token (UUID, o 24+ caracteres de
 * hexadecimal o base64url). Es mejor en las dos direcciones:
 *
 * - No mangla nombres de ruta, por largos que sean.
 * - Sigue tapando un token aunque aparezca en una ruta nueva en la que nadie
 *   pensó, que es justo el fallo que hizo falta arreglar la primera vez.
 *
 * Se mantiene aunque hoy ningún token vaya en la URL: es la red por si mañana
 * alguien añade una ruta con un token en el path.
 */

/** UUID v4, el formato de `tokenContinuacion`. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** randomBytes(32).toString('hex') son 64; los hashes SHA-256 también. */
const HEX_LARGO = /^[0-9a-f]{24,}$/i;
/** Por si algún token futuro va en base64url. */
const BASE64URL_LARGO = /^[A-Za-z0-9_-]{32,}$/;

function pareceToken(valor: string): boolean {
  return (
    UUID.test(valor) || HEX_LARGO.test(valor) || BASE64URL_LARGO.test(valor)
  );
}

export function urlSegura(url: string): string {
  const [ruta, query] = url.split('?');

  const rutaSegura = ruta
    .split('/')
    .map((seg) => (pareceToken(seg) ? '[REDACTADO]' : seg))
    .join('/');

  if (query === undefined) return rutaSegura;

  const querySegura = query
    .split('&')
    .map((par) => {
      const [clave, ...resto] = par.split('=');
      const valor = resto.join('=');
      return pareceToken(valor) ? `${clave}=[REDACTADO]` : par;
    })
    .join('&');

  return `${rutaSegura}?${querySegura}`;
}
