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
