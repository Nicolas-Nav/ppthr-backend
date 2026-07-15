import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { ClaudeService } from '../src/modules/claude/claude.service';
import { crearUsuarioYLoguear } from './utils/auth-helper';

// Smoke test del módulo Marco Estratégico: guardar/leer (1:1 con ClienteSuite,
// se actualiza en vez de crear una fila nueva) y la revisión de coherencia
// con IA. Corre contra Aiven y limpia los datos que crea al final. El
// ClienteSuite se crea vía POST /clientes-suite, igual que lo haría el frontend.
describe('Marco Estratégico (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let empresaId: number;
  let clienteSuiteId: number;
  let adminToken: string;
  let empresaToken: string;
  const adminCorreo = 'admin-marco-smoke@ppthr.cl';
  const empresaCorreo = 'empresa-marco-smoke@ppthr.cl';

  const claudeMock = {
    revisarMarcoEstrategico: jest.fn().mockResolvedValue({
      content: [
        {
          type: 'text',
          text: 'La misión y la visión están alineadas. Falta definir un KPI para el objetivo de ventas online.',
        },
      ],
    }),
    extraerTexto: (respuesta: { content: { type: string; text: string }[] }) =>
      respuesta.content.find((b) => b.type === 'text')?.text ?? '',
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(ClaudeService)
      .useValue(claudeMock)
      .compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();
    prisma = app.get(PrismaService);
    adminToken = await crearUsuarioYLoguear(app, adminCorreo, 'ADMIN');

    const empresaRes = await request(app.getHttpServer())
      .post('/empresas')
      .send({
        razonSocial: 'Smoke Test Marco SpA',
        aceptoPrivacidad: true,
        versionPolitica: 'test',
        rut: '76.999.888-3',
        tamano: 'Pequeña',
        sector: 'Servicios',
        rubro: 'QA',
        nTrabajadores: 5,
        contacto: 'QA Bot',
        correo: 'qa3@smoketest.cl',
        telefono: '+56 9 1234 5678',
        region: 'Metropolitana',
      });
    empresaId = (empresaRes.body as { id: number }).id;

    const clienteSuiteRes = await request(app.getHttpServer())
      .post('/clientes-suite')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ empresaId });
    clienteSuiteId = (clienteSuiteRes.body as { id: number }).id;

    empresaToken = await crearUsuarioYLoguear(
      app,
      empresaCorreo,
      'EMPRESA',
      clienteSuiteId,
    );
  }, 15000);

  afterAll(async () => {
    if (clienteSuiteId) {
      await prisma.marcoEstrategico.deleteMany({ where: { clienteSuiteId } });
      await prisma.usuario.deleteMany({ where: { clienteSuiteId } });
      await prisma.clienteSuite.delete({ where: { id: clienteSuiteId } });
    }
    if (empresaId) {
      await prisma.empresa.delete({ where: { id: empresaId } });
    }
    await prisma.usuario.deleteMany({ where: { correo: adminCorreo } });
    await app.close();
  });

  it('no hay Marco Estratégico todavía para este cliente', async () => {
    await request(app.getHttpServer())
      .get(`/marco-estrategico/${clienteSuiteId}`)
      .set('Authorization', `Bearer ${empresaToken}`)
      .expect(200);
    const registro = await prisma.marcoEstrategico.findUnique({
      where: { clienteSuiteId },
    });
    expect(registro).toBeNull();
  });

  it('rechaza acceso de un EMPRESA a otro ClienteSuite que no es el suyo', async () => {
    await request(app.getHttpServer())
      .get(`/marco-estrategico/${clienteSuiteId + 999999}`)
      .set('Authorization', `Bearer ${empresaToken}`)
      .expect(403);
  });

  it('crea el Marco Estratégico con los campos nuevos (propósito, puenteRrhh)', async () => {
    const res = await request(app.getHttpServer())
      .put(`/marco-estrategico/${clienteSuiteId}`)
      .set('Authorization', `Bearer ${empresaToken}`)
      .send({
        proposito: 'Ayudar a que las pymes profesionalicen su gestión',
        mision: 'Ofrecemos diagnóstico y acompañamiento de RR.HH. a pymes',
        vision: 'Ser la suite de referencia de RR.HH. para pymes en Chile',
        objetivos: ['Subir ventas 20%'],
        puenteRrhh: {
          map: {
            'Subir ventas 20%': {
              cap: 'Contratar vendedor senior',
              areas: ['Selección'],
            },
          },
          evp: 'Sueldo justo y desarrollo de carrera',
        },
      })
      .expect(200);
    const body = res.body as {
      proposito: string;
      puenteRrhh: { evp: string };
    };
    expect(body.proposito).toContain('profesionalicen');
    expect(body.puenteRrhh.evp).toBe('Sueldo justo y desarrollo de carrera');
  });

  it('actualiza (no duplica) al guardar de nuevo', async () => {
    await request(app.getHttpServer())
      .put(`/marco-estrategico/${clienteSuiteId}`)
      .set('Authorization', `Bearer ${empresaToken}`)
      .send({ vision: 'Visión actualizada' })
      .expect(200);

    const registros = await prisma.marcoEstrategico.findMany({
      where: { clienteSuiteId },
    });
    expect(registros.length).toBe(1);
    expect(registros[0].vision).toBe('Visión actualizada');
    // El PUT anterior no mandó "proposito", pero el registro ya existente
    // debe conservarlo (update parcial, no reemplazo completo).
    expect(registros[0].proposito).toContain('profesionalicen');
  });

  it('revisa coherencia con IA y devuelve { review }', async () => {
    const res = await request(app.getHttpServer())
      .post('/marco-estrategico/revisar-ia')
      .set('Authorization', `Bearer ${empresaToken}`)
      .send({
        mision: 'Ofrecemos diagnóstico...',
        objetivos: ['Subir ventas 20%'],
      })
      .expect(201);
    const body = res.body as { review: string };
    expect(body.review).toContain('KPI');
    expect(claudeMock.revisarMarcoEstrategico).toHaveBeenCalled();
  });

  it('si Claude falla (sin crédito, sin key, etc.) no tira 500, devuelve un aviso', async () => {
    claudeMock.revisarMarcoEstrategico.mockRejectedValueOnce(
      new Error('Your credit balance is too low'),
    );
    const res = await request(app.getHttpServer())
      .post('/marco-estrategico/revisar-ia')
      .set('Authorization', `Bearer ${empresaToken}`)
      .send({ mision: 'Ofrecemos diagnóstico...' })
      .expect(201);
    const body = res.body as { review: string };
    expect(body.review).toContain('no está disponible');
  });
});
