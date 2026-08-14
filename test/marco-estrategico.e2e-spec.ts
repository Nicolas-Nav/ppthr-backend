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

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configurarApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    await borrarEmpresaPorRut(prisma, '76.999.810-1');
    adminToken = await crearUsuarioYLoguear(app, adminCorreo, 'ADMIN');

    const empresaRes = await request(app.getHttpServer())
      .post('/empresas')
      .send({
        razonSocial: 'Smoke Test Marco SpA',
        aceptoPrivacidad: true,
        versionPolitica: VERSION_POLITICA_VIGENTE,
        rut: '76.999.810-1',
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
  }, 30000);

  afterAll(async () => {
    if (clienteSuiteId) {
      await prisma.marcoEstrategico.deleteMany({ where: { clienteSuiteId } });
      await prisma.usuario.deleteMany({ where: { clienteSuiteId } });
      await prisma.clienteSuite.delete({ where: { id: clienteSuiteId } });
    }
    if (empresaId) {
      // POST /empresas crea también el diagnóstico inicial, así que hay que
      // borrarlo antes que la empresa (la FK no deja al revés).
      await prisma.diagnostico.deleteMany({ where: { empresaId } });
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
  // El backend rechaza los campos que no declara el DTO
  // (`forbidNonWhitelisted`). Se deja fijado a propósito: el autosave del
  // frontend mandaba el estado completo, que incluye `empresa` (razón social,
  // tamaño, sector, rubro) — datos del ClienteSuite que el Marco solo muestra.
  // Antes se descartaban en silencio; ahora el 400 obliga a que cliente y DTO
  // no se desincronicen. El frontend manda solo los 12 campos del Marco.
  it('rechaza campos ajenos al Marco (ej. `empresa` del ClienteSuite)', async () => {
    await request(app.getHttpServer())
      .put(`/marco-estrategico/${clienteSuiteId}`)
      .set('Authorization', `Bearer ${empresaToken}`)
      .send({
        proposito: 'Con un campo de más',
        empresa: { nombre: 'Empresa Marco SpA' },
      })
      .expect(400);
  });

  it('acepta los 12 campos que manda el autosave del frontend', async () => {
    await request(app.getHttpServer())
      .put(`/marco-estrategico/${clienteSuiteId}`)
      .set('Authorization', `Bearer ${empresaToken}`)
      .send({
        proposito: 'p',
        mision: 'm',
        vision: 'v',
        propuestaValor: 'pv',
        foda: {
          fortalezas: ['f'],
          oportunidades: [],
          debilidades: [],
          amenazas: [],
          desafio: 'd',
        },
        valores: [{ nombre: 'Rigor', conducta: 'Medimos antes de opinar' }],
        objetivos: ['o'],
        estrategias: ['e'],
        iniciativas: ['i'],
        kpis: ['k'],
        seguimiento: ['s'],
        puenteRrhh: {
          map: { o: { caps: ['c'], areas: ['Selección'] } },
          evp: '',
        },
      })
      .expect(200);

    const registro = await prisma.marcoEstrategico.findUnique({
      where: { clienteSuiteId },
    });
    expect(registro?.proposito).toBe('p');
  });
});
