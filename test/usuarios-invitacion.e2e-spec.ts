import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { VERSION_POLITICA_VIGENTE } from '../src/common/politica';
import { configurarApp } from '../src/common/configurar-app';
import { PrismaService } from '../src/prisma/prisma.service';
import { CorreosService } from '../src/modules/correos/correos.service';
import { crearUsuarioYLoguear } from './utils/auth-helper';
import { borrarEmpresaPorRut } from './utils/limpieza';
import { cookieDeSesion } from './utils/sesion';
import {
  tokenDelUltimoCorreo,
  type MockDeCorreo,
} from './utils/token-de-correo';

// Smoke test de la creación de cuenta por invitación (A2, opción B): el admin
// invita, el sistema crea el usuario SIN contraseña + token, y el propio
// cliente define su contraseña con el link. Corre contra Aiven y limpia lo que
// crea. CorreosService va mockeado para no enviar correos reales.
describe('Invitación y activación de cuenta (A2) (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let adminToken: string;
  let empresaId: number;
  let clienteSuiteId: number;
  const adminCorreo = 'admin-invitacion-smoke@ppthr.cl';
  const empresaCorreo = 'qa-invitacion@smoketest.cl';
  const invitacionMock: MockDeCorreo = jest
    .fn<Promise<void>, unknown[]>()
    .mockResolvedValue(undefined);
  const correosMock = {
    avisoFormularioCompletado: jest.fn().mockResolvedValue(undefined),
    avisoEncuestaCompletada: jest.fn().mockResolvedValue(undefined),
    avisoLinkContinuacion: jest.fn().mockResolvedValue(undefined),
    avisoSolicitudPlan: jest.fn().mockResolvedValue(undefined),
    invitacionCuenta: invitacionMock,
  };

  // El enlace es el 4º argumento de invitacionCuenta(correo, nombre, empresa, url).
  function tokenDelCorreo(): string {
    return tokenDelUltimoCorreo(invitacionMock, 3, 'activar');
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
    await borrarEmpresaPorRut(prisma, '76.999.812-8');
    adminToken = await crearUsuarioYLoguear(app, adminCorreo, 'ADMIN');

    const empresaRes = await request(app.getHttpServer())
      .post('/empresas')
      .send({
        razonSocial: 'Smoke Invitacion SpA',
        aceptoPrivacidad: true,
        versionPolitica: VERSION_POLITICA_VIGENTE,
        rut: '76.999.812-8',
        tamano: 'Pequeña',
        sector: 'Servicios',
        rubro: 'QA',
        nTrabajadores: 5,
        contacto: 'QA Bot',
        correo: empresaCorreo,
        telefono: '+56 9 1234 5678',
        region: 'Metropolitana',
      });
    empresaId = (empresaRes.body as { id: number }).id;

    const csRes = await request(app.getHttpServer())
      .post('/clientes-suite')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ empresaId });
    clienteSuiteId = (csRes.body as { id: number }).id;
  }, 30000);

  afterAll(async () => {
    await prisma.usuario.deleteMany({
      where: { correo: { in: [adminCorreo, empresaCorreo] } },
    });
    if (clienteSuiteId) {
      await prisma.clienteSuite.deleteMany({ where: { id: clienteSuiteId } });
    }
    if (empresaId) {
      // POST /empresas crea también el diagnóstico inicial, así que hay que
      // borrarlo antes que la empresa (la FK no deja al revés).
      await prisma.diagnostico.deleteMany({ where: { empresaId } });
      await prisma.empresa.deleteMany({ where: { id: empresaId } });
    }
    await app.close();
  });

  it('rechaza invitar sin token de admin', async () => {
    await request(app.getHttpServer())
      .post('/usuarios/invitar')
      .send({ clienteSuiteId })
      .expect(401);
  });

  it('el admin invita: crea el usuario sin contraseña y con token', async () => {
    const res = await request(app.getHttpServer())
      .post('/usuarios/invitar')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ clienteSuiteId })
      .expect(201);
    expect((res.body as { ok: boolean }).ok).toBe(true);
    expect(invitacionMock).toHaveBeenCalled();

    const u = await prisma.usuario.findFirst({ where: { clienteSuiteId } });
    expect(u?.passwordHash).toBeNull();
    // En la BD queda el HASH del token, no el token (F-01b): 64 hex, y
    // distinto del que viaja en el enlace del correo.
    expect(u?.tokenActivacion).toMatch(/^[a-f0-9]{64}$/);
    expect(u?.tokenActivacion).not.toBe(tokenDelCorreo());
  });

  it('login antes de activar => 401 (cuenta no activada)', async () => {
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ correo: empresaCorreo, password: 'cualquiera' })
      .expect(401);
  });

  it('una invitación con token inexistente => 404', async () => {
    await request(app.getHttpServer())
      .get('/usuarios/activacion')
      .set('X-Ppthr-Token', 'token-que-no-existe')
      .expect(404);
  });

  it('el cliente ve sus datos, define la contraseña y hace login', async () => {
    // El token solo existe en el enlace del correo: en la BD está hasheado.
    const token = tokenDelCorreo();

    const datos = await request(app.getHttpServer())
      .get('/usuarios/activacion')
      .set('X-Ppthr-Token', token)
      .expect(200);
    expect((datos.body as { correo: string }).correo).toBe(empresaCorreo);

    await request(app.getHttpServer())
      .post('/usuarios/activar')
      .send({ token, password: 'Clave-cliente-1' })
      .expect(201);

    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ correo: empresaCorreo, password: 'Clave-cliente-1' })
      .expect(201);
    // El token ya no vuelve en el cuerpo: lo que confirma que la sesión quedó
    // abierta es la cookie, y que el cuerpo identifique al usuario correcto.
    expect(cookieDeSesion(login)).toMatch(/HttpOnly/i);
    expect((login.body as { usuario: { correo: string } }).usuario.correo).toBe(
      empresaCorreo,
    );
  });

  it('rechaza contraseña demasiado corta (<8) al activar', async () => {
    // la cuenta ya está activa, pero la validación del DTO corta antes: sin
    // token válido y con password corta debe fallar por validación (400).
    await request(app.getHttpServer())
      .post('/usuarios/activar')
      .send({ token: 'x', password: 'corta' })
      .expect(400);
  });

  it('no se puede reinvitar una cuenta ya activada => 400', async () => {
    await request(app.getHttpServer())
      .post('/usuarios/invitar')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ clienteSuiteId })
      .expect(400);
  });
});
