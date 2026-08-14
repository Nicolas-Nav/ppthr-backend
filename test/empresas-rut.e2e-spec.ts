import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { VERSION_POLITICA_VIGENTE } from '../src/common/politica';
import { configurarApp } from '../src/common/configurar-app';
import { PrismaService } from '../src/prisma/prisma.service';
import { crearUsuarioYLoguear } from './utils/auth-helper';
import { limpiarEmpresa } from './utils/limpieza';

/**
 * RUT de la Empresa. Hasta ago-2026 el DTO solo pedía @IsString, así que la API
 * aceptaba cualquier texto (en producción se guardó "esto-no-es-un-rut" con un
 * 201) y el campo no era único, así que la misma empresa quedaba repetida: en
 * dev había un RUT con 8 filas.
 *
 * Va en su propio archivo y no dentro de empresas.e2e-spec porque POST /empresas
 * está limitado a 5/min por IP: sumando los dos specs se pasaba del tope y los
 * tests fallaban con 429. Acá se usan exactamente 5 POST públicos.
 */
describe('Empresas · RUT (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let adminToken: string;
  const adminCorreo = 'admin-empresas-rut-smoke@ppthr.cl';
  const RUT = '76.999.814-4';
  let empresaId: number | undefined;
  let clienteSuiteId: number | undefined;

  function postEmpresa(
    rut: string,
    correo: string,
    razonSocial = 'Smoke RUT SpA',
  ) {
    return request(app.getHttpServer()).post('/empresas').send({
      razonSocial,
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
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configurarApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    adminToken = await crearUsuarioYLoguear(app, adminCorreo, 'ADMIN');

    // Puede haber quedado del run anterior: el RUT es único, así que si sigue
    // ahí el primer POST enlazaría en vez de crear y el test no probaría nada.
    const previa = await prisma.empresa.findUnique({ where: { rut: RUT } });
    if (previa) {
      await prisma.clienteSuite.deleteMany({ where: { empresaId: previa.id } });
      await limpiarEmpresa(prisma, previa.id);
    }
  }, 30000);

  afterAll(async () => {
    if (clienteSuiteId) {
      await prisma.clienteSuite.deleteMany({ where: { id: clienteSuiteId } });
    }
    await limpiarEmpresa(prisma, empresaId);
    await prisma.usuario.deleteMany({ where: { correo: adminCorreo } });
    await app.close();
  });

  // Cubre el mismo validador que rechazaba "esto-no-es-un-rut" (el texto que
  // llegó a guardarse en producción): un solo caso alcanza, y el presupuesto de
  // 5 POST públicos por minuto no da para más.
  it('rechaza un RUT con el dígito verificador malo (400)', async () => {
    // El DV correcto de 76.999.814 es 4.
    const res = await postEmpresa('76.999.814-9', 'rut-dv@smoketest.cl');
    expect(res.status).toBe(400);
  });

  it('normaliza el RUT al guardarlo', async () => {
    // Sin puntos ni guion: debe quedar guardado con formato.
    const res = await postEmpresa('769998144', 'rut-alta@smoketest.cl');
    expect(res.status).toBe(201);
    empresaId = (res.body as { id: number }).id;

    const empresa = await prisma.empresa.findUniqueOrThrow({
      where: { id: empresaId },
    });
    expect(empresa.rut).toBe(RUT);
  }, 20000);

  it('un tercero con el mismo RUT y otro correo NO puede tocar la ficha (409)', async () => {
    const antes = await prisma.empresa.findUniqueOrThrow({
      where: { id: empresaId },
    });

    const res = await postEmpresa(
      RUT,
      'intruso-rut@smoketest.cl',
      'Intrusa SpA',
    );
    expect(res.status).toBe(409);

    // F-04: la ficha queda intacta. Antes se sobrescribían contacto, correo y
    // el registro de consentimiento con lo que mandara cualquiera que supiera
    // el RUT — que en Chile es información pública.
    const despues = await prisma.empresa.findUniqueOrThrow({
      where: { id: empresaId },
    });
    expect(despues.correo).toBe(antes.correo);
    expect(despues.razonSocial).toBe(antes.razonSocial);
    expect(despues.contacto).toBe(antes.contacto);
    expect(despues.fechaConsentimiento).toEqual(antes.fechaConsentimiento);

    // Y no se filtra el correo registrado en el mensaje de error.
    expect(JSON.stringify(res.body)).not.toContain(antes.correo);
  }, 20000);

  it('el titular (mismo correo) sí continúa y reusa la empresa', async () => {
    const res = await postEmpresa(RUT, 'rut-alta@smoketest.cl', 'Otra SpA');
    expect(res.status).toBe(201);

    const body = res.body as Record<string, unknown>;
    expect(body.id).toBe(empresaId);
    // La ruta es pública: devolver la ficha completa dejaría que cualquiera
    // leyera el contacto de otra empresa escribiendo su RUT (Ley 21.719).
    expect(body.contacto).toBeUndefined();
    expect(body.correo).toBeUndefined();
    expect(body.telefono).toBeUndefined();
    expect(body.diagnostico).toBeDefined();

    // Sigue habiendo una sola empresa con ese RUT.
    const empresas = await prisma.empresa.count({ where: { rut: RUT } });
    expect(empresas).toBe(1);
  }, 20000);

  it('rechaza el formulario público si la empresa ya es ClienteSuite (409)', async () => {
    const csRes = await request(app.getHttpServer())
      .post('/clientes-suite')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ empresaId })
      .expect(201);
    clienteSuiteId = (csRes.body as { id: number }).id;

    const res = await postEmpresa(RUT, 'intruso@smoketest.cl', 'Intruso SpA');
    expect(res.status).toBe(409);

    // No le quedó ningún diagnóstico colgado al cliente.
    const diagnosticos = await prisma.diagnostico.count({
      where: { empresaId },
    });
    expect(diagnosticos).toBe(2);
  }, 20000);
});
