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
 * baste** para abrir sesión si el rol es ADMIN, que el código tampoco baste por
 * sí solo (H-10), y que EMPRESA siga entrando de una vez — el MFA es para las
 * cuentas que ven los datos de todos.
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

  /** El código que llegó por correo (3.er argumento de codigoAcceso). */
  function codigoEnviado(): string {
    const llamadas = codigoMock.mock.calls;
    const ultima = llamadas[llamadas.length - 1];
    if (!ultima) throw new Error('No se envió ningún código');
    const codigo = ultima[2];
    if (typeof codigo !== 'string') throw new Error('El código no es texto');
    return codigo;
  }

  /**
   * Paso 1 del login de un ADMIN. Devuelve la cookie del desafío, que es lo que
   * liga este paso con el canje del código (H-10).
   */
  async function loginAdmin(): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ correo: adminCorreo, password })
      .expect(200);
    const desafio = cookieLlamada(res, 'ppthr_mfa');
    if (!desafio) throw new Error('El login no entregó la cookie del desafío');
    return desafio;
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
    // El desafío va en cookie HttpOnly y NO en el cuerpo (H-10): si viajara en
    // el cuerpo no ataría nada, porque quien viera el código vería también esto.
    expect(cookieLlamada(res, 'ppthr_mfa')).toMatch(/HttpOnly/i);
    expect(JSON.stringify(res.body)).not.toContain('desafio');
  });

  it('el código y el desafío se guardan hasheados, nunca en claro', async () => {
    codigoMock.mockClear();
    await loginAdmin();

    const codigo = codigoEnviado();
    const u = await prisma.usuario.findUniqueOrThrow({
      where: { correo: adminCorreo },
    });
    expect(u.mfaCodigoHash).toMatch(/^[a-f0-9]{64}$/);
    expect(u.mfaCodigoHash).not.toBe(codigo);
    expect(u.mfaDesafioHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it('con el código correcto y el desafío sí abre la sesión', async () => {
    codigoMock.mockClear();
    const desafio = await loginAdmin();

    const res = await request(app.getHttpServer())
      .post('/auth/mfa/verificar')
      .set('Cookie', desafio)
      .send({ correo: adminCorreo, codigo: codigoEnviado() })
      .expect(201);

    expect(cookieLlamada(res, 'ppthr_sesion')).toMatch(/HttpOnly/i);
    expect((res.body as { usuario: { rol: string } }).usuario.rol).toBe(
      'ADMIN',
    );
  });

  // ─── H-10 · el código por sí solo no alcanza ─────────────────────────────
  it('el código correcto SIN la cookie del desafío no abre sesión (H-10)', async () => {
    codigoMock.mockClear();
    await loginAdmin();

    // Es el caso realista: alguien se hace con el código —buzón comprometido,
    // reenvío, previsualización, escáner de correo corporativo— pero no con el
    // navegador que puso la contraseña. Antes esto entregaba una sesión ADMIN,
    // o sea que el segundo factor reemplazaba al primero en vez de sumarse.
    const res = await request(app.getHttpServer())
      .post('/auth/mfa/verificar')
      .send({ correo: adminCorreo, codigo: codigoEnviado() })
      .expect(401);
    expect(cookieLlamada(res, 'ppthr_sesion')).toBeUndefined();
  });

  it('un desafío que no es el de este intento tampoco sirve', async () => {
    codigoMock.mockClear();
    await loginAdmin();

    await request(app.getHttpServer())
      .post('/auth/mfa/verificar')
      .set('Cookie', `ppthr_mfa=${'a'.repeat(64)}`)
      .send({ correo: adminCorreo, codigo: codigoEnviado() })
      .expect(401);
  });

  it('el código es de un solo uso', async () => {
    codigoMock.mockClear();
    const desafio = await loginAdmin();
    const codigo = codigoEnviado();

    await request(app.getHttpServer())
      .post('/auth/mfa/verificar')
      .set('Cookie', desafio)
      .send({ correo: adminCorreo, codigo })
      .expect(201);

    await request(app.getHttpServer())
      .post('/auth/mfa/verificar')
      .set('Cookie', desafio)
      .send({ correo: adminCorreo, codigo })
      .expect(401);
  });

  it('un código incorrecto no abre sesión', async () => {
    codigoMock.mockClear();
    const desafio = await loginAdmin();

    const malo = codigoEnviado() === '000000' ? '111111' : '000000';
    const res = await request(app.getHttpServer())
      .post('/auth/mfa/verificar')
      .set('Cookie', desafio)
      .send({ correo: adminCorreo, codigo: malo })
      .expect(401);
    expect(cookieLlamada(res, 'ppthr_sesion')).toBeUndefined();
  });

  it('tras 5 intentos fallidos el código se invalida (no se puede probar a ciegas)', async () => {
    codigoMock.mockClear();
    const desafio = await loginAdmin();
    const bueno = codigoEnviado();
    const malo = bueno === '000000' ? '111111' : '000000';

    // Los cinco intentos van con el mismo desafío. Esto prueba de paso que
    // fallar NO invalida el desafío: si lo invalidara, quien teclea mal una vez
    // se quedaría fuera pese a tener cinco intentos.
    for (let i = 0; i < 5; i++) {
      await request(app.getHttpServer())
        .post('/auth/mfa/verificar')
        .set('Cookie', desafio)
        .send({ correo: adminCorreo, codigo: malo })
        .expect(401);
    }

    // Ahora ni el código correcto sirve: hay que pedir uno nuevo.
    await request(app.getHttpServer())
      .post('/auth/mfa/verificar')
      .set('Cookie', desafio)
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
