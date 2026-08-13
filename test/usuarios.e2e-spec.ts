import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { VERSION_POLITICA_VIGENTE } from '../src/common/politica';
import { configurarApp } from '../src/common/configurar-app';
import { PrismaService } from '../src/prisma/prisma.service';
import { crearUsuarioYLoguear } from './utils/auth-helper';
import { borrarEmpresaPorRut } from './utils/limpieza';

// Smoke test de creación de usuarios (admin/empresa) y login. Corre contra
// Aiven y limpia los datos que crea al final.
describe('Usuarios (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let empresaId: number;
  let clienteSuiteId: number;
  let bootstrapToken: string;
  const bootstrapCorreo = 'bootstrap-admin-usuarios-smoke@ppthr.cl';

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configurarApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    await borrarEmpresaPorRut(prisma, '76.999.813-6');
    bootstrapToken = await crearUsuarioYLoguear(app, bootstrapCorreo, 'ADMIN');

    const empresaRes = await request(app.getHttpServer())
      .post('/empresas')
      .send({
        razonSocial: 'Smoke Test Usuarios SpA',
        aceptoPrivacidad: true,
        versionPolitica: VERSION_POLITICA_VIGENTE,
        rut: '76.999.813-6',
        tamano: 'Pequeña',
        sector: 'Servicios',
        rubro: 'QA',
        nTrabajadores: 5,
        contacto: 'QA Bot',
        correo: 'qa-usuarios@smoketest.cl',
        telefono: '+56 9 1234 5678',
        region: 'Metropolitana',
      });
    empresaId = (empresaRes.body as { id: number }).id;

    const clienteSuiteRes = await request(app.getHttpServer())
      .post('/clientes-suite')
      .set('Authorization', `Bearer ${bootstrapToken}`)
      .send({ empresaId });
    clienteSuiteId = (clienteSuiteRes.body as { id: number }).id;
  }, 30000);

  afterAll(async () => {
    await prisma.usuario.deleteMany({
      where: {
        correo: {
          in: [
            bootstrapCorreo,
            'admin-smoke@ppthr.cl',
            'empresa-smoke@ppthr.cl',
          ],
        },
      },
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

  it('rechaza crear usuario sin token', async () => {
    await request(app.getHttpServer())
      .post('/usuarios')
      .send({
        nombre: 'Sin Token',
        correo: 'sin-token-smoke@ppthr.cl',
        password: 'Password123',
        rol: 'ADMIN',
      })
      .expect(401);
  });

  it('crea un usuario ADMIN sin clienteSuiteId, sin devolver passwordHash', async () => {
    const res = await request(app.getHttpServer())
      .post('/usuarios')
      .set('Authorization', `Bearer ${bootstrapToken}`)
      .send({
        nombre: 'Admin Smoke',
        correo: 'admin-smoke@ppthr.cl',
        password: 'Password123',
        rol: 'ADMIN',
      })
      .expect(201);
    const body = res.body as Record<string, unknown>;
    expect(body.rol).toBe('ADMIN');
    expect(body.clienteSuiteId).toBeNull();
    expect(body.passwordHash).toBeUndefined();
  });

  it('rechaza un ADMIN con clienteSuiteId', async () => {
    await request(app.getHttpServer())
      .post('/usuarios')
      .set('Authorization', `Bearer ${bootstrapToken}`)
      .send({
        nombre: 'X',
        correo: 'x-smoke@ppthr.cl',
        password: 'Password123',
        rol: 'ADMIN',
        clienteSuiteId,
      })
      .expect(400);
  });

  it('rechaza un EMPRESA sin clienteSuiteId', async () => {
    await request(app.getHttpServer())
      .post('/usuarios')
      .set('Authorization', `Bearer ${bootstrapToken}`)
      .send({
        nombre: 'Y',
        correo: 'y-smoke@ppthr.cl',
        password: 'Password123',
        rol: 'EMPRESA',
      })
      .expect(400);
  });

  it('crea un usuario EMPRESA con clienteSuiteId', async () => {
    const res = await request(app.getHttpServer())
      .post('/usuarios')
      .set('Authorization', `Bearer ${bootstrapToken}`)
      .send({
        nombre: 'Empresa Smoke',
        correo: 'empresa-smoke@ppthr.cl',
        password: 'Password123',
        rol: 'EMPRESA',
        clienteSuiteId,
      })
      .expect(201);
    const body = res.body as { clienteSuiteId: number };
    expect(body.clienteSuiteId).toBe(clienteSuiteId);
  });

  it('rechaza correo duplicado', async () => {
    await request(app.getHttpServer())
      .post('/usuarios')
      .set('Authorization', `Bearer ${bootstrapToken}`)
      .send({
        nombre: 'Duplicado',
        correo: 'admin-smoke@ppthr.cl',
        password: 'Password123',
        rol: 'ADMIN',
      })
      .expect(400);
  });

  it('hace login con el usuario recién creado y devuelve accessToken', async () => {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ correo: 'admin-smoke@ppthr.cl', password: 'Password123' })
      .expect(201);
    const body = res.body as { accessToken: string };
    expect(body.accessToken).toBeDefined();
  });

  it('rechaza login con password incorrecta', async () => {
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ correo: 'admin-smoke@ppthr.cl', password: 'incorrecta' })
      .expect(401);
  });

  it('rechaza crear usuario con un token de rol EMPRESA (no ADMIN)', async () => {
    const empresaToken = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ correo: 'empresa-smoke@ppthr.cl', password: 'Password123' })
      .then((res) => (res.body as { accessToken: string }).accessToken);

    await request(app.getHttpServer())
      .post('/usuarios')
      .set('Authorization', `Bearer ${empresaToken}`)
      .send({
        nombre: 'Otro',
        correo: 'otro-smoke@ppthr.cl',
        password: 'Password123',
        rol: 'ADMIN',
      })
      .expect(403);
  });
});
