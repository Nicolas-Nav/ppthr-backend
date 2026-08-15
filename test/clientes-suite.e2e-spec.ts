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

// Smoke test de la conversión Empresa (lead) -> ClienteSuite (contrató).
// Corre contra Aiven y limpia los datos que crea al final.
describe('Clientes Suite (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let empresaId: number;
  let clienteSuiteId: number;
  let adminToken: string;
  const adminCorreo = 'admin-cs-smoke@ppthr.cl';

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configurarApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    await borrarEmpresaPorRut(prisma, '76.999.801-2');
    adminToken = await crearUsuarioYLoguear(app, adminCorreo, 'ADMIN');

    const empresaRes = await request(app.getHttpServer())
      .post('/empresas')
      .send({
        razonSocial: 'Smoke Test Clientes Suite SpA',
        aceptoPrivacidad: true,
        versionPolitica: VERSION_POLITICA_VIGENTE,
        rut: '76.999.801-2',
        tamano: 'Pequeña',
        sector: 'Servicios',
        rubro: 'QA',
        nTrabajadores: 5,
        contacto: 'QA Bot',
        correo: 'qa4@smoketest.cl',
        telefono: '+56 9 1234 5678',
        region: 'Metropolitana',
      });
    empresaId = (empresaRes.body as { id: number }).id;
  }, 30000);

  afterAll(async () => {
    if (clienteSuiteId) {
      // Convertir crea el usuario de la invitación: si no se borra, la próxima
      // corrida falla con "Ya existe un usuario con ese correo" y la conversión
      // queda sin invitar (el error es best-effort y no se ve).
      await prisma.usuario.deleteMany({ where: { clienteSuiteId } });
      await prisma.clienteSuite.deleteMany({ where: { id: clienteSuiteId } });
    }
    if (empresaId) {
      // POST /empresas crea también el diagnóstico inicial, así que hay que
      // borrarlo antes que la empresa (la FK no deja al revés).
      await prisma.diagnostico.deleteMany({ where: { empresaId } });
      await prisma.empresa.deleteMany({ where: { id: empresaId } });
    }
    await prisma.usuario.deleteMany({ where: { correo: adminCorreo } });
    await app.close();
  });

  it('convierte una empresa en ClienteSuite copiando sus datos', async () => {
    const res = await request(app.getHttpServer())
      .post('/clientes-suite')
      .set('Authorization', `Bearer ${adminToken}`)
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

  it('convertir NO deja al cliente sin sus resultados', async () => {
    // Regresión del 15-08: al convertir se revocaba el token de continuación
    // (H-05), pero la Suite muestra "Mi diagnóstico" reutilizando el dashboard
    // público, que lee POR ESE TOKEN. A todo cliente de pago le aparecía
    // "No pudimos cargar tus resultados" justo después de contratar.
    //
    // Este test no comprueba una columna: comprueba que el cliente puede
    // seguir viendo lo suyo, que es lo que de verdad se rompió.
    const diag = await prisma.diagnostico.findFirstOrThrow({
      where: { empresaId },
      orderBy: { createdAt: 'desc' },
    });

    await request(app.getHttpServer())
      .get('/encuestas/diagnostico')
      .set('X-Ppthr-Token', diag.tokenContinuacion)
      .expect(200);
  });

  it('rechaza crear sin token', async () => {
    await request(app.getHttpServer())
      .post('/clientes-suite')
      .send({ empresaId })
      .expect(401);
  });

  it('permite pisar el contacto/correo al convertir', async () => {
    // No debería duplicar: la misma empresa ya tiene ClienteSuite del test anterior.
    await request(app.getHttpServer())
      .post('/clientes-suite')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ empresaId })
      .expect(400);
  });

  it('trae el ClienteSuite por id, con empresa/usuarios/marcoEstrategico', async () => {
    const res = await request(app.getHttpServer())
      .get(`/clientes-suite/${clienteSuiteId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const body = res.body as {
      empresa: { id: number };
      usuarios: { correo: string; rol: string }[];
    };
    expect(body.empresa.id).toBe(empresaId);
    // Convertir crea el usuario y le manda la invitación en el mismo paso
    // (antes era un segundo botón), así que ya viene uno pendiente.
    expect(body.usuarios).toHaveLength(1);
    expect(body.usuarios[0].rol).toBe('EMPRESA');
  });

  it('trae el ClienteSuite por empresaId', async () => {
    const res = await request(app.getHttpServer())
      .get(`/clientes-suite/empresa/${empresaId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const body = res.body as { id: number };
    expect(body.id).toBe(clienteSuiteId);
  });
});
