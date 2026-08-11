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
  process.env.DATABASE_URL = `${url}${url.includes('?') ? '&' : '?'}connection_limit=3`;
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
