import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/common/configurar-app';
import { PrismaService } from '../src/prisma/prisma.service';
import * as bcrypt from 'bcrypt';
import {
  cookieLlamada as cookie,
  valorDeCookie as valorCookie,
} from './utils/sesion';

/**
 * Sesión por cookies, refresh rotativo y CSRF (F-02b) — incluye PT-14, que
 * antes no se podía escribir porque no había cookies que abusar.
 */
describe('Sesión con cookies (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const correo = 'sesion-smoke@ppthr.cl';
  const password = 'password123';

  async function login() {
    return request(app.getHttpServer())
      .post('/auth/login')
      .send({ correo, password })
      .expect(201);
  }

  // Una sesión reutilizable. El login está limitado a 10/min por IP y este
  // spec haría muchos más: los tests que no prueban el login EN SÍ comparten
  // esta, y solo abren una propia los que necesitan un token fresco (rotación,
  // logout, revocación) o los que comprueban la respuesta del propio login.
  let sesionCompartida: string;
  let csrfCompartido: string;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    configurarApp(app);
    await app.init();
    prisma = app.get(PrismaService);

    await prisma.usuario.deleteMany({ where: { correo } });
    // Se crea directo por Prisma y no por UsuariosService: el service exige
    // clienteSuiteId para el rol EMPRESA, y montar una Empresa + ClienteSuite
    // completos no aporta nada a lo que este spec prueba (la sesión). Se usa
    // EMPRESA y no ADMIN a propósito, para que el MFA del rol ADMIN no meta un
    // paso extra en medio del login.
    await prisma.usuario.create({
      data: {
        nombre: 'Sesión Smoke',
        correo,
        passwordHash: await bcrypt.hash(password, 12),
        rol: 'EMPRESA',
      },
    });

    const compartida = await login();
    sesionCompartida = cookie(compartida, 'ppthr_sesion')!;
    csrfCompartido = (compartida.body as { csrfToken: string }).csrfToken;
  }, 30000);

  afterAll(async () => {
    await prisma.usuario.deleteMany({
      where: { correo: { in: [correo, 'sesion-revoca-smoke@ppthr.cl'] } },
    });
    await app.close();
  });

  it('el login pone las cookies y NO devuelve el access token en el cuerpo', async () => {
    const res = await login();

    expect(cookie(res, 'ppthr_sesion')).toMatch(/HttpOnly/i);
    expect(cookie(res, 'ppthr_refresh')).toMatch(/HttpOnly/i);

    const cuerpo = JSON.stringify(res.body);
    // Lo que se persigue con F-02b: que el token no quede al alcance de un XSS.
    expect(cuerpo).not.toMatch(/eyJ/); // cabecera de cualquier JWT
    expect((res.body as { usuario: { correo: string } }).usuario.correo).toBe(
      correo,
    );
    expect((res.body as { csrfToken: string }).csrfToken).toHaveLength(64);
  });

  it('la cookie de sesión autentica sin cabecera Authorization', async () => {
    const yo = await request(app.getHttpServer())
      .get('/auth/session')
      .set('Cookie', sesionCompartida)
      .expect(200);
    expect((yo.body as { usuario: { correo: string } }).usuario.correo).toBe(
      correo,
    );
  });

  it('sin cookies ni token, /auth/session responde 401', async () => {
    await request(app.getHttpServer()).get('/auth/session').expect(401);
  });

  it('el refresh rota: entrega uno nuevo y el anterior deja de servir', async () => {
    const res = await login();
    const refreshViejo = cookie(res, 'ppthr_refresh')!;
    // Un navegador manda TODAS las cookies del dominio, no solo el refresh.
    const csrfViejo = cookie(res, 'ppthr_csrf')!;

    const renovado = await request(app.getHttpServer())
      .post('/auth/refresh')
      .set('Cookie', [refreshViejo, csrfViejo])
      .expect(201);

    const refreshNuevo = valorCookie(renovado, 'ppthr_refresh');
    expect(refreshNuevo).toBeDefined();
    expect(refreshNuevo).not.toBe(valorCookie(res, 'ppthr_refresh'));

    // El CSRF, en cambio, NO rota: si cambiara, una segunda pestaña abierta se
    // quedaría con el valor viejo y sus guardados fallarían con 403.
    const csrfInicial = (res.body as { csrfToken: string }).csrfToken;
    const csrfTrasRenovar = (renovado.body as { csrfToken: string }).csrfToken;
    expect(csrfTrasRenovar).toBe(csrfInicial);

    // Reusar el viejo no solo falla: delata que el token se filtró, así que se
    // revoca la familia entera y el NUEVO también deja de servir.
    await request(app.getHttpServer())
      .post('/auth/refresh')
      .set('Cookie', refreshViejo)
      .expect(401);

    await request(app.getHttpServer())
      .post('/auth/refresh')
      .set('Cookie', cookie(renovado, 'ppthr_refresh')!)
      .expect(401);
  });

  it('el logout revoca el refresh', async () => {
    const res = await login();
    const refresh = cookie(res, 'ppthr_refresh')!;
    const csrf = (res.body as { csrfToken: string }).csrfToken;

    await request(app.getHttpServer())
      .post('/auth/logout')
      .set('Cookie', [refresh, `ppthr_csrf=${csrf}`])
      .set('X-CSRF-Token', csrf)
      .expect(201);

    await request(app.getHttpServer())
      .post('/auth/refresh')
      .set('Cookie', refresh)
      .expect(401);
  });

  it('cambiar la contraseña revoca los refresh ya emitidos', async () => {
    // Usuario propio: subir tokenVersion invalida TODAS las sesiones de esa
    // cuenta —que es justamente lo que se está probando— y con el usuario
    // compartido mataría la sesión que reutilizan los demás tests.
    const otroCorreo = 'sesion-revoca-smoke@ppthr.cl';
    await prisma.usuario.deleteMany({ where: { correo: otroCorreo } });
    await prisma.usuario.create({
      data: {
        nombre: 'Revocación Smoke',
        correo: otroCorreo,
        passwordHash: await bcrypt.hash(password, 12),
        rol: 'EMPRESA',
      },
    });

    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ correo: otroCorreo, password })
      .expect(201);
    const refresh = cookie(res, 'ppthr_refresh')!;

    // Simula el restablecimiento: sube tokenVersion y revoca los refresh.
    const usuario = await prisma.usuario.findUniqueOrThrow({
      where: { correo: otroCorreo },
    });
    await prisma.usuario.update({
      where: { id: usuario.id },
      data: { tokenVersion: { increment: 1 } },
    });
    await prisma.refreshToken.updateMany({
      where: { usuarioId: usuario.id, revocadoEn: null },
      data: { revocadoEn: new Date() },
    });

    await request(app.getHttpServer())
      .post('/auth/refresh')
      .set('Cookie', refresh)
      .expect(401);

    await prisma.usuario.deleteMany({ where: { correo: otroCorreo } });
  });

  it('las respuestas de la API declaran Cache-Control: no-store (H-08)', async () => {
    // En producción el navegador llama DIRECTO al backend, así que estas
    // respuestas —las que llevan los datos reales— necesitan su propia
    // política de caché; la del frontend no las cubre.
    const yo = await request(app.getHttpServer())
      .get('/auth/session')
      .set('Cookie', sesionCompartida)
      .expect(200);
    expect(yo.headers['cache-control']).toBe('no-store');
  });

  it('el banco de preguntas sí se puede cachear: declara la suya y gana', async () => {
    const res = await request(app.getHttpServer())
      .get('/preguntas')
      .expect(200);
    expect(res.headers['cache-control']).toMatch(/max-age=3600/);
  });

  it('los eventos de sesión quedan en el registro de auditoría (H-09)', async () => {
    const usuario = await prisma.usuario.findUniqueOrThrow({
      where: { correo },
    });
    await prisma.registroAuditoria.deleteMany({
      where: { usuarioId: usuario.id },
    });

    await login();
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ correo, password: 'clave-incorrecta' })
      .expect(401);

    // El registro se escribe sin await para no retrasar el login.
    await new Promise((r) => setTimeout(r, 400));
    const eventos = await prisma.registroAuditoria.findMany({
      where: { usuarioId: usuario.id, recurso: 'sesiones' },
      select: { accion: true },
    });
    const acciones = eventos.map((e) => e.accion);
    expect(acciones).toContain('LOGIN_OK');
    expect(acciones).toContain('LOGIN_FALLIDO');
  });

  it('bloquea la CUENTA tras 10 intentos fallidos, no solo la IP (H-02)', async () => {
    // El throttler cuenta por IP y vive en la memoria de cada instancia: con 4
    // instancias en Cloud Run el límite de 10/min del login son hasta 40, y se
    // reinicia al escalar a cero. Este contador vive en la base, así que no
    // depende de la instancia ni de desde dónde se ataque.
    const correoBloqueo = 'sesion-bloqueo-smoke@ppthr.cl';
    await prisma.usuario.deleteMany({ where: { correo: correoBloqueo } });
    await prisma.usuario.create({
      data: {
        nombre: 'Bloqueo Smoke',
        correo: correoBloqueo,
        passwordHash: await bcrypt.hash(password, 12),
        rol: 'EMPRESA',
      },
    });

    // Se deja el contador a un paso del tope en vez de hacer 10 peticiones: el
    // login está limitado a 10/min por IP y este spec ya gastó varias.
    await prisma.usuario.update({
      where: { correo: correoBloqueo },
      data: { intentosLogin: 9 },
    });

    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ correo: correoBloqueo, password: 'incorrecta' })
      .expect(401);

    const u = await prisma.usuario.findUniqueOrThrow({
      where: { correo: correoBloqueo },
    });
    expect(u.bloqueadoHasta).not.toBeNull();
    expect(u.bloqueadoHasta!.getTime()).toBeGreaterThan(Date.now());
    // El contador se reinicia con el bloqueo: al vencer, la persona vuelve a
    // tener sus 10 intentos en vez de quedar a uno del bloqueo para siempre.
    expect(u.intentosLogin).toBe(0);

    // Con la contraseña CORRECTA tampoco entra mientras dure el bloqueo, y el
    // mensaje es el mismo de siempre: decir "cuenta bloqueada" confirmaría que
    // el correo existe.
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ correo: correoBloqueo, password })
      .expect(401);
    expect((res.body as { message: { message: string } }).message.message).toBe(
      'Correo o contraseña incorrectos',
    );

    await prisma.usuario.deleteMany({ where: { correo: correoBloqueo } });
  });

  // ─── PT-14 · CSRF ───────────────────────────────────────────────────────
  describe('PT-14 · CSRF', () => {
    it('una escritura con cookies pero sin cabecera X-CSRF-Token → 403', async () => {
      // Esto es exactamente lo que puede montar una página de otro sitio: el
      // navegador adjunta las cookies, pero no la cabecera, porque para
      // ponerla habría que leer un valor que CORS le impide ver.
      await request(app.getHttpServer())
        .post('/auth/logout')
        .set('Cookie', [sesionCompartida, `ppthr_csrf=${csrfCompartido}`])
        .expect(403);
    });

    it('con la cabecera pero con otro valor → 403', async () => {
      await request(app.getHttpServer())
        .post('/auth/logout')
        .set('Cookie', [sesionCompartida, `ppthr_csrf=${csrfCompartido}`])
        .set('X-CSRF-Token', 'a'.repeat(64))
        .expect(403);
    });

    it('un Origin ajeno → 403 aunque el token venga bien', async () => {
      await request(app.getHttpServer())
        .post('/auth/logout')
        .set('Origin', 'https://sitio-malicioso.test')
        .set('Cookie', [sesionCompartida, `ppthr_csrf=${csrfCompartido}`])
        .set('X-CSRF-Token', csrfCompartido)
        .expect(403);
    });

    it('se puede volver a entrar con una cookie CSRF vieja en el navegador', async () => {
      // Regresión de un fallo que solo se ve en un navegador real: al cerrar
      // sesión (o al vencer) queda la cookie ppthr_csrf. En el siguiente login
      // el cliente aún no tiene el token en memoria —solo llega en la respuesta
      // de este mismo login—, así que si el guard lo exigiera, el 403 dejaría a
      // la persona sin poder entrar nunca más.
      await request(app.getHttpServer())
        .post('/auth/login')
        .set('Cookie', 'ppthr_csrf=' + 'f'.repeat(64))
        .send({ correo, password })
        .expect(201);
    });

    it('una lectura (GET) no exige CSRF', async () => {
      await request(app.getHttpServer())
        .get('/auth/session')
        .set('Cookie', sesionCompartida)
        .expect(200);
    });
  });
});
