import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { VERSION_POLITICA_VIGENTE } from '../src/common/politica';
import { configurarApp } from '../src/common/configurar-app';
import { PrismaService } from '../src/prisma/prisma.service';
import { ClaudeService } from '../src/modules/claude/claude.service';
import { CorreosService } from '../src/modules/correos/correos.service';
import { crearUsuarioYLoguear } from './utils/auth-helper';
import { borrarEmpresaPorRut } from './utils/limpieza';

// pptxgenjs usa `import('node:fs')` internamente (dynamic import de ESM),
// que el transform CJS de ts-jest no soporta sin --experimental-vm-modules.
// Verificado aparte (fuera de Jest, con ts-node) que renderPptx() genera un
// .pptx real y válido — acá solo se prueba el flujo HTTP (status/estado/
// content-type), no el contenido binario real de pptxgenjs.
//
// write() debe devolver un ZIP real (no bytes al voleo): renderPptx()
// post-procesa el buffer con JSZip para renumerar los `cNvPr id` de cada
// slide (fix del bug de ids duplicados que hacía pedir "reparar" a
// PowerPoint), así que necesita encontrar al menos un ppt/slides/slideN.xml
// válido dentro del zip o JSZip.loadAsync() truena por archivo corrupto.
jest.mock('pptxgenjs', () => {
  // Los tipos van acá dentro y no arriba porque jest hoistea esta fábrica por
  // encima de los imports: referenciar un binding de fuera revienta con
  // "not allowed to reference any out-of-scope variables". `requireActual`
  // tipado da lo mismo que un import, sin salirse del ámbito.
  type FabricaZip = new () => {
    file(nombre: string, datos: string | Buffer): void;
    generateAsync(opciones: { type: 'nodebuffer' }): Promise<Buffer>;
  };
  const JSZipReal = jest.requireActual<FabricaZip>('jszip');
  const { randomBytes } =
    jest.requireActual<typeof import('node:crypto')>('node:crypto');
  return jest.fn().mockImplementation(() => ({
    defineLayout: jest.fn(),
    layout: '',
    ShapeType: { roundRect: 'roundRect', rect: 'rect', ellipse: 'ellipse' },
    addSlide: jest.fn().mockReturnValue({
      addShape: jest.fn(),
      addText: jest.fn(),
      addTable: jest.fn(),
      // addImage lo usa la Hoja de Ruta desde ago-2026 (logotipo de la portada
      // y diagrama SMART). Sin él en el mock, el render se caía con 500.
      addImage: jest.fn(),
      background: undefined,
    }),
    write: jest.fn().mockImplementation(async () => {
      const zip = new JSZipReal();
      zip.file(
        'ppt/slides/slide1.xml',
        '<p:sld xmlns:p="x"><p:cNvPr id="1"/></p:sld>',
      );
      // Relleno incompresible (aleatorio) solo para que el .pptx "real" del
      // test supere el umbral de tamaño mínimo; el contenido no importa acá.
      zip.file('padding.bin', randomBytes(2000));
      return await zip.generateAsync({ type: 'nodebuffer' });
    }),
  }));
});

// supertest solo trae res.body como Buffer para content-types que reconoce
// de forma nativa (ej. application/pdf). Para los OOXML de PPTX/XLSX no hay
// parser registrado, así que hay que darle uno explícito para juntar los
// bytes crudos de la respuesta.
// ResponseBase (el tipo real que espera supertest acá) extiende Stream, así
// que .on('data'/'end') funciona en runtime aunque el tipo declarado no lo
// exponga directamente.
function bufferParser(
  res: NodeJS.ReadableStream,
  callback: (err: Error | null, body: Buffer) => void,
): void {
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer) => chunks.push(chunk));
  res.on('end', () => callback(null, Buffer.concat(chunks)));
}
type ParserSuperagent = (
  res: import('superagent').Response,
  callback: (err: Error | null, body: unknown) => void,
) => void;
const bufferParserSuperagent = bufferParser as unknown as ParserSuperagent;

// Smoke test de generación/activación/descarga de informes: confirma que
// los 3 formatos (PDF, PPTX, XLSX) se arman como archivos reales y no
// vacíos, y que la empresa puede descargarlos apenas el admin los genera. Corre contra Aiven y limpia los datos que crea al final.
describe('Informes (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let empresaId: number;
  let clienteSuiteId: number;
  let diagnosticoId: number;
  let adminToken: string;
  let empresaToken: string;
  const adminCorreo = 'admin-informes-smoke@ppthr.cl';
  const empresaCorreo = 'empresa-informes-smoke@ppthr.cl';

  const contenidoPorTipo: Record<string, unknown> = {
    EJECUTIVO: {
      laEmpresa:
        'La empresa presta servicios de consultoría. Este informe entrega una mirada ejecutiva de su gestión de personas.',
      mercado:
        'El mercado del sector está en expansión y con presión por talento calificado.',
      queSignifica:
        'Retener a la gente buena y mantener el cumplimiento al día son las dos palancas.',
      planAccion: [
        {
          titulo: 'Cerrar brecha legal',
          prioridad: 'CRITICO',
          plazo: 'Esta semana',
          problema: 'Falta el registro de asistencia.',
          porQueImporta: 'Expone a fiscalización.',
          solucion: 'Implementar un control horario.',
          comoHacerlo: 'Usar un reloj o app que registre entrada y salida.',
        },
      ],
      fortalezas: ['Relaciones laborales sanas.'],
      resumenFortalezas: 'Su casa tiene un cumplimiento sólido.',
      conclusion:
        'La empresa está en un nivel intermedio; la prioridad es cerrar lo legal.',
      // Faltaba en el mock aunque la interfaz lo declara obligatorio. Lo
      // destapó la validación de esquema (H-15): el render lo consume y con un
      // contenido real ausente habría fallado la descarga, no la generación.
      pasosASeguir: [
        { cuando: 'Esta semana', accion: 'Revisar los contratos vigentes.' },
        { cuando: 'Este mes', accion: 'Implementar el control horario.' },
      ],
    },
    HOJA_RUTA: {
      portada: {
        empresa: 'Smoke Test Informes SpA',
        nivelMadurezGlobal: 'Nivel 2 — Básico (35%)',
        fecha: '2026',
      },
      accionesPrioritarias: [
        {
          grupo: 'CUMPLIMIENTO_LEGAL',
          accion: 'Ordenar contratos',
          especifico: 'Escriturar y firmar todos los contratos',
          indicador: '100% con contrato firmado',
          alcanzable: 'Plantilla estándar',
          relevante: 'Evita multa DT',
          plazo: '15 días',
          responsable: 'RR.HH.',
        },
      ],
      accionesRecomendables: [
        {
          accion: 'Evaluación de desempeño',
          especifico: 'Modelo simple anual',
          indicador: '% evaluados',
          alcanzable: 'Pauta común',
          relevante: 'Desarrolla al equipo',
          cuando: 'a futuro',
        },
      ],
      accionesCondicionales: [],
      cierre: 'Podemos acompañar la ejecución.',
    },
    GANTT: {
      tareas: [
        {
          fase: 'CUMPLIMIENTO',
          tarea: 'Ordenar contratos',
          pasos: ['1) Revisar contratos', '2) Firmar anexos'],
          dimension: 'Cumplimiento Legal',
          prioridad: 'Alta',
          responsable: 'RR.HH.',
          inicioMes: 1,
          duracionSemanas: 2,
        },
      ],
    },
  };

  // `fallosPendientes` deja que un test haga fallar las primeras respuestas
  // para comprobar el reintento (ver el test del final).
  let fallosPendientes = 0;
  const claudeMock = {
    generarInforme: jest.fn((tipo: 'EJECUTIVO' | 'HOJA_RUTA' | 'GANTT') => {
      if (fallosPendientes > 0) {
        fallosPendientes--;
        // JSON roto, igual que el que devolvió Claude en producción el 15-08.
        return {
          content: [{ type: 'text', text: '{"laEmpresa" "sin dos puntos"}' }],
        };
      }
      return {
        content: [
          { type: 'text', text: JSON.stringify(contenidoPorTipo[tipo]) },
        ],
      };
    }),
    extraerTexto: (respuesta: { content: { type: string; text: string }[] }) =>
      respuesta.content.find((b) => b.type === 'text')?.text ?? '',
    parsearJsonInforme: (texto: string) => JSON.parse(texto) as unknown,
  };
  const correosMock = {
    avisoFormularioCompletado: jest.fn().mockResolvedValue(undefined),
    avisoEncuestaCompletada: jest.fn().mockResolvedValue(undefined),
    avisoLinkContinuacion: jest.fn().mockResolvedValue(undefined),
    avisoInformeActivado: jest.fn().mockResolvedValue(undefined),
  };

  let informeEjecutivoId: number;
  let informeHojaRutaId: number;
  let informeGanttId: number;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(ClaudeService)
      .useValue(claudeMock)
      .overrideProvider(CorreosService)
      .useValue(correosMock)
      .compile();

    app = moduleFixture.createNestApplication();
    configurarApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    await borrarEmpresaPorRut(prisma, '76.999.809-8');
    adminToken = await crearUsuarioYLoguear(app, adminCorreo, 'ADMIN');

    const empresaRes = await request(app.getHttpServer())
      .post('/empresas')
      .send({
        razonSocial: 'Smoke Test Informes SpA',
        aceptoPrivacidad: true,
        versionPolitica: VERSION_POLITICA_VIGENTE,
        rut: '76.999.809-8',
        tamano: 'Pequeña',
        sector: 'Servicios',
        rubro: 'QA',
        nTrabajadores: 5,
        contacto: 'QA Bot',
        correo: 'qa-informes@smoketest.cl',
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

    const diagnostico = await prisma.diagnostico.create({
      data: { empresaId },
    });
    diagnosticoId = diagnostico.id;
  }, 30000);

  afterAll(async () => {
    if (diagnosticoId) {
      await prisma.informeGenerado.deleteMany({
        where: { diagnosticoId },
      });
      await prisma.diagnostico.deleteMany({ where: { id: diagnosticoId } });
    }
    if (clienteSuiteId) {
      await prisma.usuario.deleteMany({ where: { clienteSuiteId } });
      await prisma.clienteSuite.deleteMany({ where: { id: clienteSuiteId } });
    }
    if (empresaId) {
      // Además del diagnóstico de la prueba, POST /empresas crea el inicial:
      // se barren todos los de la empresa antes de borrarla (la FK no deja al
      // revés).
      const restantes = await prisma.diagnostico.findMany({
        where: { empresaId },
        select: { id: true },
      });
      await prisma.informeGenerado.deleteMany({
        where: { diagnosticoId: { in: restantes.map((d) => d.id) } },
      });
      await prisma.diagnostico.deleteMany({ where: { empresaId } });
      await prisma.empresa.deleteMany({ where: { id: empresaId } });
    }
    await prisma.usuario.deleteMany({ where: { correo: adminCorreo } });
    await app.close();
  });

  it('genera el Informe Ejecutivo, que queda ACTIVADO solo', async () => {
    const res = await request(app.getHttpServer())
      .post(`/informes/diagnostico/${diagnosticoId}/EJECUTIVO`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(201);
    const body = res.body as { id: number; estado: string };
    informeEjecutivoId = body.id;
    expect(body.estado).toBe('ACTIVADO');
  });

  it('genera la Hoja de Ruta, que queda ACTIVADA en el mismo paso', async () => {
    const res = await request(app.getHttpServer())
      .post(`/informes/diagnostico/${diagnosticoId}/HOJA_RUTA`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(201);
    const body = res.body as { id: number; estado: string };
    informeHojaRutaId = body.id;
    expect(body.estado).toBe('ACTIVADO');
  });

  it('genera la Carta Gantt', async () => {
    const res = await request(app.getHttpServer())
      .post(`/informes/diagnostico/${diagnosticoId}/GANTT`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(201);
    const body = res.body as { id: number; estado: string };
    informeGanttId = body.id;
    expect(body.estado).toBe('ACTIVADO');
  });

  it('EMPRESA descarga el Informe Ejecutivo (ACTIVADO) como PDF real', async () => {
    const res = await request(app.getHttpServer())
      .post(`/informes/${informeEjecutivoId}/descargar`)
      .set('Authorization', `Bearer ${empresaToken}`)
      .expect(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    const buffer = res.body as Buffer;
    expect(buffer.length).toBeGreaterThan(100);
    expect(buffer.subarray(0, 4).toString('utf-8')).toBe('%PDF');
  });

  // Ago-2026: se eliminó el paso "Activar". Generar es la entrega completa —
  // el informe nace ACTIVADO y sale por correo—, así que la empresa puede
  // descargarlo apenas el admin lo genera.
  it('EMPRESA descarga la Hoja de Ruta como PPTX real, sin paso de activación', async () => {
    const res = await request(app.getHttpServer())
      .post(`/informes/${informeHojaRutaId}/descargar`)
      .set('Authorization', `Bearer ${empresaToken}`)
      .buffer(true)
      .parse(bufferParserSuperagent)
      .expect(200);
    expect(res.headers['content-type']).toBe(
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    );
    const buffer = res.body as Buffer;
    expect(buffer.length).toBeGreaterThan(1000);
    expect(buffer.subarray(0, 2).toString('utf-8')).toBe('PK');
  });

  it('ADMIN puede descargar la Carta Gantt como XLSX real', async () => {
    const res = await request(app.getHttpServer())
      .post(`/informes/${informeGanttId}/descargar`)
      .set('Authorization', `Bearer ${adminToken}`)
      .buffer(true)
      .parse(bufferParserSuperagent)
      .expect(200);
    expect(res.headers['content-type']).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    const buffer = res.body as Buffer;
    expect(buffer.length).toBeGreaterThan(1000);
    expect(buffer.subarray(0, 2).toString('utf-8')).toBe('PK');
  });

  it('rechaza descargar un informe inexistente', async () => {
    await request(app.getHttpServer())
      .post('/informes/999999999/descargar')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(404);
  });

  it('EMPRESA lista los informes de su diagnóstico (los 3 generados)', async () => {
    const res = await request(app.getHttpServer())
      .get(`/informes/diagnostico/${diagnosticoId}`)
      .set('Authorization', `Bearer ${empresaToken}`)
      .expect(200);
    const body = res.body as { tipo: string; estado: string }[];
    expect(body.length).toBe(3);
    const tipos = body.map((i) => i.tipo).sort();
    expect(tipos).toEqual(['EJECUTIVO', 'GANTT', 'HOJA_RUTA']);
    // la metadata no incluye el contenidoJson pesado
    expect(body[0]).not.toHaveProperty('contenidoJson');
  });

  it('rechaza listar informes de un diagnóstico inexistente', async () => {
    await request(app.getHttpServer())
      .get('/informes/diagnostico/999999999')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(404);
  });

  it('reintenta si Claude devuelve un JSON roto, en vez de rendirse', async () => {
    // Pasó en producción: Claude devolvió JSON inválido con stop_reason
    // end_turn (no se cortó, salió mal). Sin reintento, la generación en
    // segundo plano moría y el cliente esperaba 2,5 min en "finalizando" y
    // otros 65 s al descargar, porque el informe se generaba recién ahí.
    fallosPendientes = 2;
    claudeMock.generarInforme.mockClear();

    const diag = await prisma.diagnostico.findFirstOrThrow({
      where: { empresaId },
      orderBy: { createdAt: 'desc' },
    });
    await prisma.informeGenerado.deleteMany({
      where: { diagnosticoId: diag.id, tipo: 'EJECUTIVO' },
    });

    await request(app.getHttpServer())
      .post(`/informes/diagnostico/${diag.id}/EJECUTIVO`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(201);

    // Dos respuestas rotas y la tercera buena: tres llamadas.
    expect(claudeMock.generarInforme).toHaveBeenCalledTimes(3);
  }, 30000);
});
