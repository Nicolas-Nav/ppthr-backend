import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

// Smoke test de creación de usuarios (admin/empresa) y login. Corre contra
// Aiven y limpia los datos que crea al final.
describe('Usuarios (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let empresaId: number;
  let clienteSuiteId: number;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();
    prisma = app.get(PrismaService);

    const empresaRes = await request(app.getHttpServer())
      .post('/empresas')
      .send({
        razonSocial: 'Smoke Test Usuarios SpA',
        rut: '76.999.888-5',
        tamano: 'Pequeña',
        sector: 'Servicios',
        rubro: 'QA',
        nTrabajadores: 5,
        contacto: 'QA Bot',
        correo: 'qa-usuarios@smoketest.cl',
        telefono: '+56 9 1234 5678',
      });
    empresaId = (empresaRes.body as { id: number }).id;

    const clienteSuiteRes = await request(app.getHttpServer())
      .post('/clientes-suite')
      .send({ empresaId });
    clienteSuiteId = (clienteSuiteRes.body as { id: number }).id;
  }, 15000);

  afterAll(async () => {
    await prisma.usuario.deleteMany({
      where: {
        correo: { in: ['admin-smoke@ppthr.cl', 'empresa-smoke@ppthr.cl'] },
      },
    });
    if (clienteSuiteId) {
      await prisma.clienteSuite.deleteMany({ where: { id: clienteSuiteId } });
    }
    if (empresaId) {
      await prisma.empresa.deleteMany({ where: { id: empresaId } });
    }
    await app.close();
  });

  it('crea un usuario ADMIN sin clienteSuiteId, sin devolver passwordHash', async () => {
    const res = await request(app.getHttpServer())
      .post('/usuarios')
      .send({
        nombre: 'Admin Smoke',
        correo: 'admin-smoke@ppthr.cl',
        password: 'password123',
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
      .send({
        nombre: 'X',
        correo: 'x-smoke@ppthr.cl',
        password: 'password123',
        rol: 'ADMIN',
        clienteSuiteId,
      })
      .expect(400);
  });

  it('rechaza un EMPRESA sin clienteSuiteId', async () => {
    await request(app.getHttpServer())
      .post('/usuarios')
      .send({
        nombre: 'Y',
        correo: 'y-smoke@ppthr.cl',
        password: 'password123',
        rol: 'EMPRESA',
      })
      .expect(400);
  });

  it('crea un usuario EMPRESA con clienteSuiteId', async () => {
    const res = await request(app.getHttpServer())
      .post('/usuarios')
      .send({
        nombre: 'Empresa Smoke',
        correo: 'empresa-smoke@ppthr.cl',
        password: 'password123',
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
      .send({
        nombre: 'Duplicado',
        correo: 'admin-smoke@ppthr.cl',
        password: 'password123',
        rol: 'ADMIN',
      })
      .expect(400);
  });

  it('hace login con el usuario recién creado y devuelve accessToken', async () => {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ correo: 'admin-smoke@ppthr.cl', password: 'password123' })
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
});
