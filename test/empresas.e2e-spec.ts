import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { VERSION_POLITICA_VIGENTE } from '../src/common/politica';
import { configurarApp } from '../src/common/configurar-app';
import { PrismaService } from '../src/prisma/prisma.service';
import { crearUsuarioYLoguear } from './utils/auth-helper';
import { limpiarEmpresa, borrarEmpresaPorRut } from './utils/limpieza';

// Smoke test del CRUD de Empresa que no cubren los otros specs: actualizar
// (PATCH) y eliminar (DELETE), incluyendo el bloqueo de borrar una Empresa
// que ya se convirtió en ClienteSuite. Corre contra Aiven y limpia lo suyo.
describe('Empresas CRUD (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let adminToken: string;
  const adminCorreo = 'admin-empresas-crud-smoke@ppthr.cl';
  const idsCreados: number[] = [];
  const clienteSuiteIds: number[] = [];

  async function crearEmpresa(rut: string, correo: string): Promise<number> {
    const res = await request(app.getHttpServer()).post('/empresas').send({
      razonSocial: 'Smoke CRUD SpA',
      aceptoPrivacidad: true,
      versionPolitica: VERSION_POLITICA_VIGENTE,
      rut,
      tamano: 'Pequeña',
      sector: 'Servicios',
      rubro: 'QA',
      nTrabajadores: 5,
      contacto: 'QA Bot',
      correo,
      telefono: '+56 9 1234 5678',
      region: 'Metropolitana',
    });
    const id = (res.body as { id: number }).id;
    idsCreados.push(id);
    return id;
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configurarApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    for (const rut of ['76.999.802-0', '76.999.803-9', '76.999.804-7']) {
      await borrarEmpresaPorRut(prisma, rut);
    }
    adminToken = await crearUsuarioYLoguear(app, adminCorreo, 'ADMIN');
  }, 30000);

  afterAll(async () => {
    for (const csId of clienteSuiteIds) {
      await prisma.clienteSuite.deleteMany({ where: { id: csId } });
    }
    // POST /empresas crea también el diagnóstico inicial, así que la empresa
    // se borra con todo lo que cuelga de ella (el helper va por relación).
    for (const id of idsCreados) {
      await limpiarEmpresa(prisma, id);
    }
    await prisma.usuario.deleteMany({ where: { correo: adminCorreo } });
    await app.close();
  });

  it('actualiza parcialmente una empresa (PATCH)', async () => {
    const id = await crearEmpresa('76.999.802-0', 'crud1@smoketest.cl');
    const res = await request(app.getHttpServer())
      .patch(`/empresas/${id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ razonSocial: 'Nombre Actualizado SpA', region: 'Valparaíso' })
      .expect(200);
    const body = res.body as { razonSocial: string; region: string };
    expect(body.razonSocial).toBe('Nombre Actualizado SpA');
    expect(body.region).toBe('Valparaíso');
  }, 20000);

  it('rechaza PATCH sin token', async () => {
    const id = idsCreados[0];
    await request(app.getHttpServer())
      .patch(`/empresas/${id}`)
      .send({ razonSocial: 'x' })
      .expect(401);
  });

  it('elimina una empresa sin ClienteSuite (DELETE)', async () => {
    const id = await crearEmpresa('76.999.803-9', 'crud2@smoketest.cl');
    await request(app.getHttpServer())
      .delete(`/empresas/${id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const enBase = await prisma.empresa.findUnique({ where: { id } });
    expect(enBase).toBeNull();
  }, 20000);

  it('rechaza eliminar una empresa que ya es ClienteSuite (400)', async () => {
    const id = await crearEmpresa('76.999.804-7', 'crud3@smoketest.cl');
    const csRes = await request(app.getHttpServer())
      .post('/clientes-suite')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ empresaId: id })
      .expect(201);
    clienteSuiteIds.push((csRes.body as { id: number }).id);

    await request(app.getHttpServer())
      .delete(`/empresas/${id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(400);

    // La empresa sigue existiendo (no se borró).
    const enBase = await prisma.empresa.findUnique({ where: { id } });
    expect(enBase).not.toBeNull();
  }, 20000);
});
