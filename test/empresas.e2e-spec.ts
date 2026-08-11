import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { crearUsuarioYLoguear } from './utils/auth-helper';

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
      versionPolitica: 'test',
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
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();
    prisma = app.get(PrismaService);
    adminToken = await crearUsuarioYLoguear(app, adminCorreo, 'ADMIN');
  }, 15000);

  afterAll(async () => {
    for (const csId of clienteSuiteIds) {
      await prisma.clienteSuite.deleteMany({ where: { id: csId } });
    }
    for (const id of idsCreados) {
      // POST /empresas crea también el diagnóstico inicial, así que hay que
      // borrarlo antes que la empresa (la FK no deja al revés).
      await prisma.diagnostico.deleteMany({ where: { empresaId: id } });
      await prisma.empresa.deleteMany({ where: { id } });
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

  // Hasta ago-2026 el RUT solo tenía @IsString en el DTO y no era único: se
  // guardaba cualquier texto y la misma empresa quedaba repetida en la tabla.
  describe('RUT', () => {
    it('rechaza un RUT con dígito verificador malo (400)', async () => {
      const res = await request(app.getHttpServer()).post('/empresas').send({
        razonSocial: 'Smoke RUT SpA',
        aceptoPrivacidad: true,
        versionPolitica: 'test',
        rut: '76.999.814-9', // el DV correcto es 4
        tamano: 'Pequeña',
        sector: 'Servicios',
        rubro: 'QA',
        nTrabajadores: 5,
        contacto: 'QA Bot',
        correo: 'rut-malo@smoketest.cl',
        region: 'Metropolitana',
      });
      expect(res.status).toBe(400);
    });

    it('rechaza texto que no es un RUT (400)', async () => {
      const res = await request(app.getHttpServer()).post('/empresas').send({
        razonSocial: 'Smoke RUT SpA',
        aceptoPrivacidad: true,
        versionPolitica: 'test',
        rut: 'esto-no-es-un-rut',
        tamano: 'Pequeña',
        sector: 'Servicios',
        rubro: 'QA',
        nTrabajadores: 5,
        contacto: 'QA Bot',
        correo: 'rut-texto@smoketest.cl',
        region: 'Metropolitana',
      });
      expect(res.status).toBe(400);
    });

    it('normaliza el RUT y no duplica la empresa si se repite', async () => {
      // Sin puntos ni guion: debe quedar guardado con formato.
      const id = await crearEmpresa('769998144', 'rut-dedup@smoketest.cl');
      const empresa = await prisma.empresa.findUniqueOrThrow({ where: { id } });
      expect(empresa.rut).toBe('76.999.814-4');

      // Mismo RUT escrito distinto: se reusa la ficha y se le cuelga otro
      // diagnóstico, no se crea una empresa nueva.
      const otroId = await crearEmpresa(
        '76.999.814-4',
        'rut-dedup2@smoketest.cl',
      );
      expect(otroId).toBe(id);
      const diagnosticos = await prisma.diagnostico.count({
        where: { empresaId: id },
      });
      expect(diagnosticos).toBe(2);
    }, 30000);

    it('no devuelve los datos de contacto de la empresa que ya existía', async () => {
      const res = await request(app.getHttpServer()).post('/empresas').send({
        razonSocial: 'Smoke RUT Repetido SpA',
        aceptoPrivacidad: true,
        versionPolitica: 'test',
        rut: '76.999.814-4',
        tamano: 'Pequeña',
        sector: 'Servicios',
        rubro: 'QA',
        nTrabajadores: 5,
        contacto: 'QA Bot',
        correo: 'rut-dedup3@smoketest.cl',
        region: 'Metropolitana',
      });
      expect(res.status).toBe(201);
      const body = res.body as Record<string, unknown>;
      expect(body.telefono).toBeUndefined();
      expect(body.correo).toBeUndefined();
      expect(body.contacto).toBeUndefined();
      expect(body.diagnostico).toBeDefined();
    }, 30000);

    it('rechaza el formulario público si la empresa ya es ClienteSuite (409)', async () => {
      const id = await crearEmpresa('76.999.815-2', 'rut-suite@smoketest.cl');
      const csRes = await request(app.getHttpServer())
        .post('/clientes-suite')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ empresaId: id })
        .expect(201);
      clienteSuiteIds.push((csRes.body as { id: number }).id);

      const res = await request(app.getHttpServer()).post('/empresas').send({
        razonSocial: 'Intruso SpA',
        aceptoPrivacidad: true,
        versionPolitica: 'test',
        rut: '76.999.815-2',
        tamano: 'Pequeña',
        sector: 'Servicios',
        rubro: 'QA',
        nTrabajadores: 5,
        contacto: 'Intruso',
        correo: 'intruso@smoketest.cl',
        region: 'Metropolitana',
      });
      expect(res.status).toBe(409);

      // No le quedó ningún diagnóstico colgado al cliente.
      const diagnosticos = await prisma.diagnostico.count({
        where: { empresaId: id },
      });
      expect(diagnosticos).toBe(1); // solo el de su propia creación
    }, 30000);
  });
});
