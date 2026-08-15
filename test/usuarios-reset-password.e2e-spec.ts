import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/common/configurar-app';
import { PrismaService } from '../src/prisma/prisma.service';
import { CorreosService } from '../src/modules/correos/correos.service';
import { crearUsuarioYLoguear } from './utils/auth-helper';
import { cookieDeSesion, loginAdminConMfa } from './utils/sesion';
import {
  tokenDelUltimoCorreo,
  type MockDeCorreo,
} from './utils/token-de-correo';

// Smoke test de "recuperar contraseña": pedir el link por correo, definir una
// contraseña nueva con el token, y confirmar que la vieja deja de servir.
// Corre contra Aiven y limpia lo que crea. CorreosService va mockeado.
describe('Recuperar contraseña (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const correo = 'reset-password-smoke@ppthr.cl';
  // Coincide con el password hardcodeado en crearUsuarioYLoguear (bypass del
  // DTO, no pasa por la validación de contraseña fuerte al crearse).
  const passwordVieja = 'password123';
  const recuperarMock: MockDeCorreo = jest
    .fn<Promise<void>, unknown[]>()
    .mockResolvedValue(undefined);
  // La cuenta es ADMIN, así que su login pasa por el segundo factor y hay que
  // poder leer el código igual que se lee el enlace de recuperación.
  const codigoMock: MockDeCorreo = jest
    .fn<Promise<void>, unknown[]>()
    .mockResolvedValue(undefined);
  const correosMock = {
    avisoFormularioCompletado: jest.fn().mockResolvedValue(undefined),
    avisoEncuestaCompletada: jest.fn().mockResolvedValue(undefined),
    avisoLinkContinuacion: jest.fn().mockResolvedValue(undefined),
    avisoSolicitudPlan: jest.fn().mockResolvedValue(undefined),
    invitacionCuenta: jest.fn().mockResolvedValue(undefined),
    recuperarPassword: recuperarMock,
    codigoAcceso: codigoMock,
  };

  // El token en claro solo existe en el enlace del correo (en la BD queda su
  // hash), así que se captura cuando se emite: un test intermedio hace
  // mockClear() y después ya no está en las llamadas del mock.
  let tokenEnClaro = '';
  function tokenDelCorreo(): string {
    if (recuperarMock.mock.calls.length > 0) {
      tokenEnClaro = tokenDelUltimoCorreo(recuperarMock, 2, 'restablecer');
    }
    return tokenEnClaro;
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(CorreosService)
      .useValue(correosMock)
      .compile();

    app = moduleFixture.createNestApplication();
    configurarApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    // Crea el usuario directo por service (bypass del DTO, igual que el resto
    // de los helpers de test) con la contraseña "vieja".
    await crearUsuarioYLoguear(app, correo, 'ADMIN');
  }, 30000);

  afterAll(async () => {
    await prisma.usuario.deleteMany({ where: { correo } });
    await app.close();
  });

  it('pedir recuperación de un correo existente manda el correo y guarda el token', async () => {
    await request(app.getHttpServer())
      .post('/usuarios/recuperar')
      .send({ correo })
      .expect(201);
    expect(recuperarMock).toHaveBeenCalled();

    // En la BD queda el HASH, no el token (F-01b).
    const u = await prisma.usuario.findUnique({ where: { correo } });
    expect(u?.tokenReset).toMatch(/^[a-f0-9]{64}$/);
    expect(u?.tokenResetExpira).toBeTruthy();
    expect(u?.tokenReset).not.toBe(tokenDelCorreo());
  });

  it('pedir recuperación de un correo inexistente responde igual ok, sin mandar correo', async () => {
    recuperarMock.mockClear();
    await request(app.getHttpServer())
      .post('/usuarios/recuperar')
      .send({ correo: 'no-existe-smoke@ppthr.cl' })
      .expect(201);
    expect(recuperarMock).not.toHaveBeenCalled();
  });

  it('un token de reset inexistente => 404', async () => {
    await request(app.getHttpServer())
      .get('/usuarios/reset')
      .set('X-Ppthr-Token', 'token-que-no-existe')
      .expect(404);
  });

  it('rechaza una contraseña débil al restablecer (400)', async () => {
    await request(app.getHttpServer())
      .post('/usuarios/restablecer')
      .send({ token: tokenDelCorreo(), password: 'todaminuscula1' })
      .expect(400);
  });

  // 40 s: este test hace el login de DOS pasos del MFA (la cuenta es ADMIN),
  // varios bcrypt de coste 12 y una decena de idas y vueltas a la base remota.
  // El tope por defecto del proyecto son 15 s y se quedaba corto por latencia,
  // no por comportamiento.
  it('ve sus datos, define una contraseña nueva y la vieja deja de servir', async () => {
    // El token solo existe en el enlace del correo.
    const token = tokenDelCorreo();

    // Sesión abierta ANTES del reset: es la del atacante en el caso que
    // motiva restablecer la contraseña.
    const sesionPrevia = await loginAdminConMfa(
      app.getHttpServer(),
      codigoMock,
      correo,
      passwordVieja,
    );
    const cookiePrevia = cookieDeSesion(sesionPrevia);
    // Con esa sesión sí se puede operar mientras siga siendo válida.
    await request(app.getHttpServer())
      .get('/empresas')
      .set('Cookie', cookiePrevia)
      .expect(200);

    const datos = await request(app.getHttpServer())
      .get('/usuarios/reset')
      .set('X-Ppthr-Token', token)
      .expect(200);
    expect((datos.body as { correo: string }).correo).toBe(correo);

    const passwordNueva = 'NuevaPassword456';
    await request(app.getHttpServer())
      .post('/usuarios/restablecer')
      .send({ token, password: passwordNueva })
      .expect(201);

    // El token queda inutilizado (single-use).
    const uDespues = await prisma.usuario.findUnique({ where: { correo } });
    expect(uDespues?.tokenReset).toBeNull();

    // La contraseña nueva sirve. Responde 200 y no 201 porque es una cuenta
    // ADMIN: llega hasta el segundo factor, que es exactamente la prueba de
    // que la contraseña se aceptó (con una incorrecta ni se emite el código).
    const conNueva = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ correo, password: passwordNueva })
      .expect(200);
    expect((conNueva.body as { mfaRequerido: boolean }).mfaRequerido).toBe(
      true,
    );

    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ correo, password: passwordVieja })
      .expect(401);

    // Lo importante (F-08): la sesión emitida antes del reset queda cortada.
    // Hasta ago-2026 seguía funcionando hasta 24 h, así que restablecer la
    // contraseña no expulsaba a quien la hubiera robado.
    await request(app.getHttpServer())
      .get('/empresas')
      .set('Cookie', cookiePrevia)
      .expect(401);
  }, 40000);
});
