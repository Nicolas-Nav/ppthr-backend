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

// Smoke test de Solicitud (Plan de Acción / Acompañamiento): el pedido hoy
// se dispara por WhatsApp, el admin lo registra a mano y le hace seguimiento
// de estado (SOLICITADO -> CONFIRMADO -> PAGADO). Corre contra Aiven y
// limpia los datos que crea al final.
describe('Solicitudes (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let empresaId: number;
  let solicitudId: number;
  let adminToken: string;
  let diagToken: string;
  const adminCorreo = 'admin-solicitudes-smoke@ppthr.cl';
  const correosMock = {
    avisoFormularioCompletado: jest.fn().mockResolvedValue(undefined),
    avisoEncuestaCompletada: jest.fn().mockResolvedValue(undefined),
    avisoLinkContinuacion: jest.fn().mockResolvedValue(undefined),
    avisoSolicitudPlan: jest.fn().mockResolvedValue(undefined),
    invitacionCuenta: jest.fn().mockResolvedValue(undefined),
  };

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
    await borrarEmpresaPorRut(prisma, '76.999.811-K');
    adminToken = await crearUsuarioYLoguear(app, adminCorreo, 'ADMIN');

    const empresaRes = await request(app.getHttpServer())
      .post('/empresas')
      .send({
        razonSocial: 'Smoke Test Solicitudes SpA',
        aceptoPrivacidad: true,
        versionPolitica: VERSION_POLITICA_VIGENTE,
        rut: '76.999.811-K',
        tamano: 'Pequeña',
        sector: 'Servicios',
        rubro: 'QA',
        nTrabajadores: 5,
        contacto: 'QA Bot',
        correo: 'qa-solicitudes@smoketest.cl',
        telefono: '+56 9 1234 5678',
        region: 'Metropolitana',
      });
    empresaId = (empresaRes.body as { id: number }).id;

    // Diagnóstico para tener un token de continuación (credencial del endpoint
    // público de solicitud).
    const diag = await prisma.diagnostico.create({ data: { empresaId } });
    diagToken = diag.tokenContinuacion;
  }, 30000);

  afterAll(async () => {
    if (empresaId) {
      await prisma.solicitud.deleteMany({ where: { empresaId } });
      await prisma.diagnostico.deleteMany({ where: { empresaId } });
      await prisma.empresa.deleteMany({ where: { id: empresaId } });
    }
    await prisma.usuario.deleteMany({ where: { correo: adminCorreo } });
    await app.close();
  });

  it('rechaza crear sin token', async () => {
    await request(app.getHttpServer())
      .post('/solicitudes')
      .send({ empresaId, tipoServicio: 'PLAN_ACCION', montoUf: 1 })
      .expect(401);
  });

  it('crea una Solicitud de Plan de Acción en estado SOLICITADO', async () => {
    const res = await request(app.getHttpServer())
      .post('/solicitudes')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ empresaId, tipoServicio: 'PLAN_ACCION', montoUf: 1 })
      .expect(201);
    const body = res.body as {
      id: number;
      estado: string;
      tipoServicio: string;
    };
    solicitudId = body.id;
    expect(body.estado).toBe('SOLICITADO');
    expect(body.tipoServicio).toBe('PLAN_ACCION');
  });

  // Hasta ago-2026 esto devolvía 500: el `findUniqueOrThrow` del servicio
  // lanza P2025, que no es HttpException, y el filtro global lo trataba como
  // un fallo inesperado. Ahora HttpExceptionFilter traduce P2025 a 404.
  it('rechaza crear para una empresa que no existe (404)', async () => {
    await request(app.getHttpServer())
      .post('/solicitudes')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        empresaId: empresaId + 999999,
        tipoServicio: 'PLAN_ACCION',
        montoUf: 1,
      })
      .expect(404);
  });

  it('avanza el estado a CONFIRMADO y luego PAGADO', async () => {
    const resConfirmado = await request(app.getHttpServer())
      .patch(`/solicitudes/${solicitudId}/estado`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ estado: 'CONFIRMADO' })
      .expect(200);
    expect((resConfirmado.body as { estado: string }).estado).toBe(
      'CONFIRMADO',
    );

    const resPagado = await request(app.getHttpServer())
      .patch(`/solicitudes/${solicitudId}/estado`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ estado: 'PAGADO' })
      .expect(200);
    expect((resPagado.body as { estado: string }).estado).toBe('PAGADO');
  });

  it('trae la Solicitud por id, con sus informes', async () => {
    const res = await request(app.getHttpServer())
      .get(`/solicitudes/${solicitudId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const body = res.body as { id: number; informes: unknown[] };
    expect(body.id).toBe(solicitudId);
    expect(body.informes).toEqual([]);
  });

  it('trae las Solicitudes de una empresa', async () => {
    const res = await request(app.getHttpServer())
      .get(`/solicitudes/empresa/${empresaId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const body = res.body as { id: number }[];
    expect(body.map((s) => s.id)).toContain(solicitudId);
  });

  it('crea una Solicitud pública desde Resultados (token del diagnóstico), con monto fijo por servicio', async () => {
    const res = await request(app.getHttpServer())
      .post('/solicitudes/publica')
      .send({ token: diagToken, tipoServicio: 'ACOMPANAMIENTO' })
      .expect(201);
    expect((res.body as { ok: boolean }).ok).toBe(true);

    const sol = await prisma.solicitud.findFirst({
      where: { empresaId, tipoServicio: 'ACOMPANAMIENTO' },
      orderBy: { id: 'desc' },
    });
    expect(sol?.estado).toBe('SOLICITADO');
    expect(Number(sol?.montoUf)).toBe(4);
  });

  it('rechaza la solicitud pública con un token inválido (404)', async () => {
    await request(app.getHttpServer())
      .post('/solicitudes/publica')
      .send({ token: 'token-inexistente', tipoServicio: 'PLAN_ACCION' })
      .expect(404);
  });
});
