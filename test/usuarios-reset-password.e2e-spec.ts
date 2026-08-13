import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/common/configurar-app';
import { PrismaService } from '../src/prisma/prisma.service';
import { CorreosService } from '../src/modules/correos/correos.service';
import { crearUsuarioYLoguear } from './utils/auth-helper';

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
  const recuperarMock = jest.fn().mockResolvedValue(undefined);
  const correosMock = {
    avisoFormularioCompletado: jest.fn().mockResolvedValue(undefined),
    avisoEncuestaCompletada: jest.fn().mockResolvedValue(undefined),
    avisoLinkContinuacion: jest.fn().mockResolvedValue(undefined),
    avisoSolicitudPlan: jest.fn().mockResolvedValue(undefined),
    invitacionCuenta: jest.fn().mockResolvedValue(undefined),
    recuperarPassword: recuperarMock,
  };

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

    const u = await prisma.usuario.findUnique({ where: { correo } });
    expect(u?.tokenReset).toBeTruthy();
    expect(u?.tokenResetExpira).toBeTruthy();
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
      .get('/usuarios/reset/token-que-no-existe')
      .expect(404);
  });

  it('rechaza una contraseña débil al restablecer (400)', async () => {
    const u = await prisma.usuario.findUnique({ where: { correo } });
    await request(app.getHttpServer())
      .post('/usuarios/restablecer')
      .send({ token: u!.tokenReset, password: 'todaminuscula1' })
      .expect(400);
  });

  it('ve sus datos, define una contraseña nueva y la vieja deja de servir', async () => {
    const u = await prisma.usuario.findUnique({ where: { correo } });
    const token = u!.tokenReset!;

    // Sesión abierta ANTES del reset: es la del atacante en el caso que
    // motiva restablecer la contraseña.
    const sesionPrevia = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ correo, password: passwordVieja })
      .expect(201);
    const tokenPrevio = (sesionPrevia.body as { accessToken: string })
      .accessToken;
    // Con esa sesión sí se puede operar mientras siga siendo válida.
    await request(app.getHttpServer())
      .get('/empresas')
      .set('Authorization', `Bearer ${tokenPrevio}`)
      .expect(200);

    const datos = await request(app.getHttpServer())
      .get(`/usuarios/reset/${token}`)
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

    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ correo, password: passwordNueva })
      .expect(201);

    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ correo, password: passwordVieja })
      .expect(401);

    // Lo importante (F-08): la sesión emitida antes del reset queda cortada.
    // Hasta ago-2026 seguía funcionando hasta 24 h, así que restablecer la
    // contraseña no expulsaba a quien la hubiera robado.
    await request(app.getHttpServer())
      .get('/empresas')
      .set('Authorization', `Bearer ${tokenPrevio}`)
      .expect(401);
  });
});
