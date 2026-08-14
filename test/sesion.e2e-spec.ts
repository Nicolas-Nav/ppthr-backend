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
  }, 30000);

  afterAll(async () => {
    await prisma.usuario.deleteMany({ where: { correo } });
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
    const res = await login();
    const sesion = cookie(res, 'ppthr_sesion')!;

    const yo = await request(app.getHttpServer())
      .get('/auth/session')
      .set('Cookie', sesion)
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
    const res = await login();
    const refresh = cookie(res, 'ppthr_refresh')!;

    // Simula el restablecimiento: sube tokenVersion y revoca los refresh.
    const usuario = await prisma.usuario.findUniqueOrThrow({
      where: { correo },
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
  });

  // ─── PT-14 · CSRF ───────────────────────────────────────────────────────
  describe('PT-14 · CSRF', () => {
    it('una escritura con cookies pero sin cabecera X-CSRF-Token → 403', async () => {
      const res = await login();
      const sesion = cookie(res, 'ppthr_sesion')!;
      const csrf = (res.body as { csrfToken: string }).csrfToken;

      // Esto es exactamente lo que puede montar una página de otro sitio: el
      // navegador adjunta las cookies, pero no la cabecera, porque para
      // ponerla habría que leer un valor que CORS le impide ver.
      await request(app.getHttpServer())
        .post('/auth/logout')
        .set('Cookie', [sesion, `ppthr_csrf=${csrf}`])
        .expect(403);
    });

    it('con la cabecera pero con otro valor → 403', async () => {
      const res = await login();
      const sesion = cookie(res, 'ppthr_sesion')!;
      const csrf = (res.body as { csrfToken: string }).csrfToken;

      await request(app.getHttpServer())
        .post('/auth/logout')
        .set('Cookie', [sesion, `ppthr_csrf=${csrf}`])
        .set('X-CSRF-Token', 'a'.repeat(64))
        .expect(403);
    });

    it('un Origin ajeno → 403 aunque el token venga bien', async () => {
      const res = await login();
      const sesion = cookie(res, 'ppthr_sesion')!;
      const csrf = (res.body as { csrfToken: string }).csrfToken;

      await request(app.getHttpServer())
        .post('/auth/logout')
        .set('Origin', 'https://sitio-malicioso.test')
        .set('Cookie', [sesion, `ppthr_csrf=${csrf}`])
        .set('X-CSRF-Token', csrf)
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
      const res = await login();
      await request(app.getHttpServer())
        .get('/auth/session')
        .set('Cookie', cookie(res, 'ppthr_sesion')!)
        .expect(200);
    });
  });
});
