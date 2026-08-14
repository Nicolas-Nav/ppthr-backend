import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/common/configurar-app';
import { PrismaService } from '../src/prisma/prisma.service';
import { CorreosService } from '../src/modules/correos/correos.service';
import { cookieLlamada } from './utils/sesion';
import type { MockDeCorreo } from './utils/token-de-correo';

/**
 * Segundo factor por correo para el rol ADMIN.
 *
 * Se comprueba lo que importa de verdad: que la contraseña correcta **no
 * baste** para abrir sesión si el rol es ADMIN, y que EMPRESA siga entrando de
 * una sola vez (el MFA es solo para las cuentas que ven los datos de todos).
 */
describe('MFA por correo (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const codigoMock: MockDeCorreo = jest
    .fn<Promise<void>, unknown[]>()
    .mockResolvedValue(undefined);

  const adminCorreo = 'admin-mfa-smoke@ppthr.cl';
  const empresaCorreo = 'empresa-mfa-smoke@ppthr.cl';
  const password = 'Password123';

  /** El código que llegó por correo (2º argumento de codigoAcceso). */
  function codigoEnviado(): string {
    const llamadas = codigoMock.mock.calls;
    const ultima = llamadas[llamadas.length - 1];
    if (!ultima) throw new Error('No se envió ningún código');
    const codigo = ultima[2];
    if (typeof codigo !== 'string') throw new Error('Código no es texto');
    return codigo;
  }

  beforeAll(async () => {
    const correosMock = {
      avisoFormularioCompletado: jest.fn().mockResolvedValue(undefined),
      avisoEncuestaCompletada: jest.fn().mockResolvedValue(undefined),
      avisoLinkContinuacion: jest.fn().mockResolvedValue(undefined),
      avisoSolicitudPlan: jest.fn().mockResolvedValue(undefined),
      invitacionCuenta: jest.fn().mockResolvedValue(undefined),
      recuperarPassword: jest.fn().mockResolvedValue(undefined),
      informeGenerado: jest.fn().mockResolvedValue(undefined),
      avisoBorradoProximo: jest.fn().mockResolvedValue(undefined),
      codigoAcceso: codigoMock,
    };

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

    await prisma.usuario.deleteMany({
      where: { correo: { in: [adminCorreo, empresaCorreo] } },
    });
    const hash = await bcrypt.hash(password, 12);
    await prisma.usuario.create({
      data: {
        nombre: 'Admin MFA',
        correo: adminCorreo,
        passwordHash: hash,
        rol: 'ADMIN',
      },
    });
    await prisma.usuario.create({
      data: {
        nombre: 'Empresa MFA',
        correo: empresaCorreo,
        passwordHash: hash,
        rol: 'EMPRESA',
      },
    });
  }, 30000);

  afterAll(async () => {
    await prisma.usuario.deleteMany({
      where: { correo: { in: [adminCorreo, empresaCorreo] } },
    });
    await app.close();
  });

  it('un ADMIN con la contraseña correcta NO recibe sesión: pide el código', async () => {
    codigoMock.mockClear();
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ correo: adminCorreo, password })
      .expect(200);

    expect((res.body as { mfaRequerido: boolean }).mfaRequerido).toBe(true);
    // Lo esencial: no se abre sesión con solo la contraseña.
    expect(cookieLlamada(res, 'ppthr_sesion')).toBeUndefined();
    expect(codigoMock).toHaveBeenCalledTimes(1);
  });

  it('el código se guarda hasheado, nunca en claro', async () => {
    codigoMock.mockClear();
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ correo: adminCorreo, password })
      .expect(200);

    const codigo = codigoEnviado();
    const u = await prisma.usuario.findUniqueOrThrow({
      where: { correo: adminCorreo },
    });
    expect(u.mfaCodigoHash).toMatch(/^[a-f0-9]{64}$/);
    expect(u.mfaCodigoHash).not.toBe(codigo);
  });

  it('con el código correcto sí abre la sesión', async () => {
    codigoMock.mockClear();
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ correo: adminCorreo, password })
      .expect(200);

    const res = await request(app.getHttpServer())
      .post('/auth/mfa/verificar')
      .send({ correo: adminCorreo, codigo: codigoEnviado() })
      .expect(201);

    expect(cookieLlamada(res, 'ppthr_sesion')).toMatch(/HttpOnly/i);
    expect((res.body as { usuario: { rol: string } }).usuario.rol).toBe(
      'ADMIN',
    );
  });

  it('el código es de un solo uso', async () => {
    codigoMock.mockClear();
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ correo: adminCorreo, password })
      .expect(200);
    const codigo = codigoEnviado();

    await request(app.getHttpServer())
      .post('/auth/mfa/verificar')
      .send({ correo: adminCorreo, codigo })
      .expect(201);

    await request(app.getHttpServer())
      .post('/auth/mfa/verificar')
      .send({ correo: adminCorreo, codigo })
      .expect(401);
  });

  it('un código incorrecto no abre sesión', async () => {
    codigoMock.mockClear();
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ correo: adminCorreo, password })
      .expect(200);

    const malo = codigoEnviado() === '000000' ? '111111' : '000000';
    const res = await request(app.getHttpServer())
      .post('/auth/mfa/verificar')
      .send({ correo: adminCorreo, codigo: malo })
      .expect(401);
    expect(cookieLlamada(res, 'ppthr_sesion')).toBeUndefined();
  });

  it('tras 5 intentos fallidos el código se invalida (no se puede probar a ciegas)', async () => {
    codigoMock.mockClear();
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ correo: adminCorreo, password })
      .expect(200);
    const bueno = codigoEnviado();
    const malo = bueno === '000000' ? '111111' : '000000';

    for (let i = 0; i < 5; i++) {
      await request(app.getHttpServer())
        .post('/auth/mfa/verificar')
        .send({ correo: adminCorreo, codigo: malo })
        .expect(401);
    }

    // Ahora ni el código correcto sirve: hay que pedir uno nuevo.
    await request(app.getHttpServer())
      .post('/auth/mfa/verificar')
      .send({ correo: adminCorreo, codigo: bueno })
      .expect(401);
  });

  it('un EMPRESA entra de una sola vez, sin segundo factor', async () => {
    codigoMock.mockClear();
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ correo: empresaCorreo, password })
      .expect(201);

    expect(cookieLlamada(res, 'ppthr_sesion')).toMatch(/HttpOnly/i);
    expect(codigoMock).not.toHaveBeenCalled();
  });

  it('si el correo no sale, avisa (503) en vez de dejar esperando un código que no llega', async () => {
    codigoMock.mockClear();
    codigoMock.mockRejectedValueOnce(new Error('SMTP caído'));

    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ correo: adminCorreo, password })
      .expect(503);

    // Se restituye para no arrastrar el fallo a los tests siguientes.
    codigoMock.mockResolvedValue(undefined);
  });

  it('no revela si el correo existe: verificar sin login previo da 401 igual', async () => {
    await request(app.getHttpServer())
      .post('/auth/mfa/verificar')
      .send({ correo: 'no-existe-mfa@ppthr.cl', codigo: '123456' })
      .expect(401);
  });
});
