import { globalAgent } from 'http';
import { Socket } from 'net';

/**
 * DIAGNÓSTICO TEMPORAL — quitar cuando el ECONNRESET de CI esté resuelto.
 *
 * En CI cuatro tests fallan con `read ECONNRESET` y jest solo imprime ese
 * texto: no dice qué conexión se cortó. Puede ser el servidor de la propia
 * app, Postgres, o el SMTP falso del puerto 1, y cada una lleva a un arreglo
 * distinto. Aquí se anota el destino y el syscall para no seguir adivinando.
 *
 * No reproduce en Windows: con la misma base en Docker y el mismo comando,
 * las 16 suites pasan. Por eso el dato tiene que salir del propio CI.
 *
 * El listener solo observa: no consume el error, que sigue llegando al test.
 */
/* eslint-disable @typescript-eslint/unbound-method, @typescript-eslint/no-unsafe-return --
   Envolver un método del prototipo de Node exige justo lo que estas reglas
   prohíben: guardar el método suelto y devolver lo que devuelva. `connect`
   tiene cuatro sobrecargas, así que los argumentos se pasan tal cual sin
   mirarlos. Es andamiaje de diagnóstico y sale junto con este bloque. */
const conectar = Socket.prototype.connect;
Socket.prototype.connect = function (this: Socket, ...args: never[]) {
  // El destino se anota AL CONECTAR: cuando el error llega, el socket ya está
  // destruido y `remoteAddress` viene vacío — que es justo el dato que hace
  // falta para saber a quién se estaba hablando.
  // Node normaliza antes de llegar acá: `args[0]` puede ser el array
  // `[opciones, callback]` en vez de las opciones. Comprobado, no supuesto.
  const crudo: unknown = args[0];
  const primero: unknown = Array.isArray(crudo) ? crudo[0] : crudo;
  let destino = '?';
  if (typeof primero === 'object' && primero !== null) {
    const o = primero as { host?: string; port?: number; path?: string };
    destino = o.path ?? `${o.host ?? 'localhost'}:${o.port ?? '?'}`;
  } else if (typeof primero === 'number') {
    destino = `${typeof args[1] === 'string' ? args[1] : 'localhost'}:${primero}`;
  }

  this.on('error', (err: NodeJS.ErrnoException) => {
    console.error(
      `[socket] ${err.syscall ?? '?'} ${err.code ?? '?'} hacia ${destino}`,
    );
  });
  return conectar.apply(this, args);
};
/* eslint-enable @typescript-eslint/unbound-method, @typescript-eslint/no-unsafe-return */

/**
 * Tope de conexiones para los e2e.
 *
 * Cada spec levanta su propia app Nest con su PrismaClient, y el pool por
 * defecto de Prisma es (nº de CPUs × 2 + 1) conexiones. Aiven tiene pocos slots,
 * así que basta con que un `afterAll` falle —y la app no alcance a cerrarse—
 * para que la suite se caiga a la mitad con "FATAL: sorry, too many clients
 * already", que en el log aparece como timeouts del `beforeAll` y despista.
 */
const url = process.env.DATABASE_URL;
if (url && !url.includes('connection_limit')) {
  // El 3 es la ración de Aiven, no una verdad universal: es una base remota y
  // compartida con pocos slots. En CI la base es un contenedor al lado, con
  // sus 100 conexiones para ella sola, y ese mismo 3 se volvía el problema en
  // vez de la solución: el test de /health manda 20 peticiones a la vez, con
  // 3 conexiones las otras 17 hacen cola y se comen el `pool_timeout`, que
  // sale por pantalla como "Base de datos no disponible" — un fallo de la
  // base que en realidad era el tope que le pusimos nosotros.
  const local = /localhost|127\.0\.0\.1/.test(url);
  const limite = local ? 20 : 3;
  const sep = url.includes('?') ? '&' : '?';
  // pool_timeout explícito: si alguna vez vuelve a haber cola, que el error
  // diga que hubo cola y no que la base se cayó.
  process.env.DATABASE_URL = `${url}${sep}connection_limit=${limite}&pool_timeout=20`;
}

/**
 * Sin keep-alive en el cliente de los tests.
 *
 * Desde Node 19 el agente HTTP global reutiliza sockets y los suelta a los
 * 5000 ms; el servidor de Node los cierra exactamente a los 5000 ms también.
 * Con ese empate, cualquier test que pause más de 5 s entre peticiones —los
 * que esperan el informe, los que recorren las 9 dimensiones, las tandas de
 * /health— reutiliza un socket que el servidor acaba de cerrar y recibe un
 * `read ECONNRESET`. Sale como si la aplicación hubiera fallado y no falló
 * nada: es la carrera entre dos relojes iguales.
 *
 * En CI se veía y en local no porque depende de los milisegundos: cambia con
 * lo que tarde la base en responder.
 *
 * Se apaga solo en los tests. En producción el keep-alive sí interesa —ahorra
 * el saludo TLS en cada petición— y quien reintenta ahí es el navegador.
 */
// El tipo `Agent` de @types/node no declara `keepAlive` —vive en las opciones
// del constructor—, pero la propiedad existe y Node la consulta en cada
// petición. Comprobado antes de escribir esto: tras mutarla, el servidor
// recibe `Connection: close`.
(globalAgent as unknown as { keepAlive: boolean }).keepAlive = false;

/**
 * Sin servidor de correo en los tests.
 *
 * Los specs crean empresas de mentira con direcciones de mentira
 * (crud1@smoketest.cl), así que no hay nada que mandar. Apuntando a localhost
 * la conexión se rechaza al instante y `enviar()` lo registra y sigue; con un
 * host real cada POST se queda esperando el timeout del SMTP.
 */
process.env.SMTP_HOST = 'localhost';
process.env.SMTP_PORT = '1';
process.env.SMTP_USER = 'tests@localhost';
process.env.SMTP_PASS = 'tests';
