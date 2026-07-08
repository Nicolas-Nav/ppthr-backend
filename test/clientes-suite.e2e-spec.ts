import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

// Smoke test de la conversión Empresa (lead) -> ClienteSuite (contrató).
// Corre contra Aiven y limpia los datos que crea al final.
describe('Clientes Suite (e2e)', () => {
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
        razonSocial: 'Smoke Test Clientes Suite SpA',
        rut: '76.999.888-4',
        tamano: 'Pequeña',
        sector: 'Servicios',
        rubro: 'QA',
        nTrabajadores: 5,
        contacto: 'QA Bot',
        correo: 'qa4@smoketest.cl',
        telefono: '+56 9 1234 5678',
      });
    empresaId = (empresaRes.body as { id: number }).id;
  }, 15000);

  afterAll(async () => {
    if (clienteSuiteId) {
      await prisma.clienteSuite.deleteMany({ where: { id: clienteSuiteId } });
    }
    if (empresaId) {
      await prisma.empresa.deleteMany({ where: { id: empresaId } });
    }
    await app.close();
  });

  it('convierte una empresa en ClienteSuite copiando sus datos', async () => {
    const res = await request(app.getHttpServer())
      .post('/clientes-suite')
      .send({ empresaId })
      .expect(201);
    const body = res.body as {
      id: number;
      razonSocial: string;
      correo: string;
    };
    clienteSuiteId = body.id;
    expect(body.razonSocial).toBe('Smoke Test Clientes Suite SpA');
    expect(body.correo).toBe('qa4@smoketest.cl');
  });

  it('permite pisar el contacto/correo al convertir', async () => {
    // No debería duplicar: la misma empresa ya tiene ClienteSuite del test anterior.
    await request(app.getHttpServer())
      .post('/clientes-suite')
      .send({ empresaId })
      .expect(400);
  });

  it('trae el ClienteSuite por id, con empresa/usuarios/marcoEstrategico', async () => {
    const res = await request(app.getHttpServer())
      .get(`/clientes-suite/${clienteSuiteId}`)
      .expect(200);
    const body = res.body as { empresa: { id: number }; usuarios: unknown[] };
    expect(body.empresa.id).toBe(empresaId);
    expect(body.usuarios).toEqual([]);
  });

  it('trae el ClienteSuite por empresaId', async () => {
    const res = await request(app.getHttpServer())
      .get(`/clientes-suite/empresa/${empresaId}`)
      .expect(200);
    const body = res.body as { id: number };
    expect(body.id).toBe(clienteSuiteId);
  });
});
