import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { ClaudeService } from '../src/modules/claude/claude.service';

// Smoke test del módulo Marco Estratégico: guardar/leer (1:1 con ClienteSuite,
// se actualiza en vez de crear una fila nueva) y la revisión de coherencia
// con IA. Corre contra Aiven y limpia los datos que crea al final.
// No existe todavía un endpoint para crear ClienteSuite, así que se crea
// directo con Prisma (fuera del alcance de este módulo).
describe('Marco Estratégico (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let empresaId: number;
  let clienteSuiteId: number;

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

    const empresa = await prisma.empresa.create({
      data: {
        razonSocial: 'Smoke Test Marco SpA',
        rut: '76.999.888-3',
        tamano: 'Pequeña',
        sector: 'Servicios',
        rubro: 'QA',
        nTrabajadores: 5,
        contacto: 'QA Bot',
        correo: 'qa3@smoketest.cl',
        region: 'Metropolitana',
      },
    });
    empresaId = empresa.id;

    const clienteSuite = await prisma.clienteSuite.create({
      data: {
        empresaId,
        razonSocial: empresa.razonSocial,
        rut: empresa.rut,
        contacto: empresa.contacto,
        correo: empresa.correo,
      },
    });
    clienteSuiteId = clienteSuite.id;
  });

  afterAll(async () => {
    if (clienteSuiteId) {
      await prisma.marcoEstrategico.deleteMany({ where: { clienteSuiteId } });
      await prisma.clienteSuite.delete({ where: { id: clienteSuiteId } });
    }
    if (empresaId) {
      await prisma.empresa.delete({ where: { id: empresaId } });
    }
    await app.close();
  });

  it('no hay Marco Estratégico todavía para este cliente', async () => {
    await request(app.getHttpServer())
      .get(`/marco-estrategico/${clienteSuiteId}`)
      .expect(200);
    const registro = await prisma.marcoEstrategico.findUnique({
      where: { clienteSuiteId },
    });
    expect(registro).toBeNull();
  });

  it('crea el Marco Estratégico con los campos nuevos (propósito, puenteRrhh)', async () => {
    const res = await request(app.getHttpServer())
      .put(`/marco-estrategico/${clienteSuiteId}`)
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
      .send({ mision: 'Ofrecemos diagnóstico...' })
      .expect(201);
    const body = res.body as { review: string };
    expect(body.review).toContain('no está disponible');
  });
});
