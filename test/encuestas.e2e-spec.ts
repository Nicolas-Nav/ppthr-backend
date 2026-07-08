import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { ClaudeService } from '../src/modules/claude/claude.service';
import { CorreosService } from '../src/modules/correos/correos.service';

// Smoke test del flujo completo de encuesta: crear empresa -> iniciar
// diagnóstico -> validar tipo de respuesta -> progreso -> finalizar y
// calcular puntaje. Corre contra la base real de Aiven (no hay BD de test
// separada todavía) y limpia los datos que crea al final.
//
// Claude y Correos se mockean para no depender de la API key real ni de SMTP.
describe('Flujo de encuesta (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let empresaId: number;
  let token: string;

  const claudeMock = {
    generarInforme: jest.fn().mockResolvedValue({
      content: [
        { type: 'text', text: JSON.stringify({ resumenEjecutivo: 'ok' }) },
      ],
    }),
    extraerTexto: (respuesta: { content: { type: string; text: string }[] }) =>
      respuesta.content.find((b) => b.type === 'text')?.text ?? '',
  };
  const correosMock = {
    avisoFormularioCompletado: jest.fn().mockResolvedValue(undefined),
    avisoEncuestaCompletada: jest.fn().mockResolvedValue(undefined),
    avisoLinkContinuacion: jest.fn().mockResolvedValue(undefined),
  };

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
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();

    prisma = app.get(PrismaService);
  }, 15000);

  afterAll(async () => {
    if (empresaId) {
      const diagnosticos = await prisma.diagnostico.findMany({
        where: { empresaId },
      });
      const diagnosticoIds = diagnosticos.map((d) => d.id);
      await prisma.respuestaDiagnostico.deleteMany({
        where: { diagnosticoId: { in: diagnosticoIds } },
      });
      await prisma.dimensionResultado.deleteMany({
        where: { diagnosticoId: { in: diagnosticoIds } },
      });
      await prisma.informeGenerado.deleteMany({
        where: { diagnosticoId: { in: diagnosticoIds } },
      });
      await prisma.diagnostico.deleteMany({ where: { empresaId } });
      await prisma.empresa.delete({ where: { id: empresaId } });
    }
    await app.close();
  });

  it('crea una empresa', async () => {
    const res = await request(app.getHttpServer())
      .post('/empresas')
      .send({
        razonSocial: 'Smoke Test SpA',
        rut: '76.999.888-1',
        tamano: 'Pequeña',
        sector: 'Servicios',
        rubro: 'QA',
        nTrabajadores: 5,
        contacto: 'QA Bot',
        correo: 'qa@smoketest.cl',
        telefono: '+56 9 1234 5678',
      })
      .expect(201);
    empresaId = (res.body as { id: number }).id;
    expect(empresaId).toBeDefined();
  });

  it('inicia un diagnóstico en estado FORMULARIO', async () => {
    const res = await request(app.getHttpServer())
      .post(`/encuestas/iniciar?empresaId=${empresaId}`)
      .expect(201);
    const body = res.body as { tokenContinuacion: string; estado: string };
    token = body.tokenContinuacion;
    expect(body.estado).toBe('FORMULARIO');
  });

  it('el progreso trae las 292 preguntas del banco, ninguna respondida', async () => {
    const res = await request(app.getHttpServer())
      .get(`/encuestas/${token}/progreso`)
      .expect(200);
    const body = res.body as {
      totalPreguntas: number;
      totalRespondidas: number;
    };
    expect(body.totalPreguntas).toBe(292);
    expect(body.totalRespondidas).toBe(0);
  });

  it('rechaza guardar valorCumplimiento en una pregunta de escala 1-5', async () => {
    // Dimensión sin gates, para no interferir con el test de gates de más abajo.
    const pregunta = await prisma.pregunta.findFirstOrThrow({
      where: { tipoRespuesta: 'ESCALA_1_5', dimension: 'Marco Estratégico' },
    });
    await request(app.getHttpServer())
      .post(`/encuestas/${token}/respuestas`)
      .send({ preguntaId: pregunta.id, valorCumplimiento: 'CUMPLE' })
      .expect(400);
  });

  it('rechaza guardar valorEscala en una pregunta de cumplimiento', async () => {
    const pregunta = await prisma.pregunta.findFirstOrThrow({
      where: { tipoRespuesta: 'CUMPLIMIENTO' },
    });
    await request(app.getHttpServer())
      .post(`/encuestas/${token}/respuestas`)
      .send({ preguntaId: pregunta.id, valorEscala: 3 })
      .expect(400);
  });

  it('guarda una respuesta de escala válida y la marca como brecha', async () => {
    const pregunta = await prisma.pregunta.findFirstOrThrow({
      where: { tipoRespuesta: 'ESCALA_1_5', dimension: 'Marco Estratégico' },
    });
    const res = await request(app.getHttpServer())
      .post(`/encuestas/${token}/respuestas`)
      .send({ preguntaId: pregunta.id, valorEscala: 1 })
      .expect(201);
    const body = res.body as { esBrecha: boolean };
    expect(body.esBrecha).toBe(true);
  });

  it('el gate real oculta y vuelve a mostrar preguntas dependientes', async () => {
    const control = await prisma.pregunta.findFirstOrThrow({
      where: {
        dimension: 'Estructura Organizacional',
        texto: '¿Existen descriptores/perfiles de cargo escritos?',
      },
    });
    const dependientes = await prisma.pregunta.findMany({
      where: { preguntaCondicionId: control.id },
    });
    expect(dependientes.length).toBe(3);

    const idsDependientes = dependientes.map((d) => d.id);
    const progresoAntes = await request(app.getHttpServer())
      .get(`/encuestas/${token}/progreso`)
      .expect(200);
    const todasVisiblesAntes = (
      progresoAntes.body as { dimensiones: { preguntas: { id: number }[] }[] }
    ).dimensiones.flatMap((d) => d.preguntas.map((p) => p.id));
    for (const id of idsDependientes) {
      expect(todasVisiblesAntes).toContain(id);
    }

    // Responder "1" (No existe) en la pregunta de control oculta las 3 dependientes.
    await request(app.getHttpServer())
      .post(`/encuestas/${token}/respuestas`)
      .send({ preguntaId: control.id, valorEscala: 1 })
      .expect(201);

    const progresoOculto = await request(app.getHttpServer())
      .get(`/encuestas/${token}/progreso`)
      .expect(200);
    const visiblesOculto = (
      progresoOculto.body as { dimensiones: { preguntas: { id: number }[] }[] }
    ).dimensiones.flatMap((d) => d.preguntas.map((p) => p.id));
    for (const id of idsDependientes) {
      expect(visiblesOculto).not.toContain(id);
    }

    // No se puede responder una pregunta oculta por un gate.
    await request(app.getHttpServer())
      .post(`/encuestas/${token}/respuestas`)
      .send({ preguntaId: idsDependientes[0], valorEscala: 3 })
      .expect(400);

    // Responder "5" (Consolidado) en la de control las vuelve a mostrar.
    await request(app.getHttpServer())
      .post(`/encuestas/${token}/respuestas`)
      .send({ preguntaId: control.id, valorEscala: 5 })
      .expect(201);

    const progresoVisible = await request(app.getHttpServer())
      .get(`/encuestas/${token}/progreso`)
      .expect(200);
    const visiblesDeNuevo = (
      progresoVisible.body as { dimensiones: { preguntas: { id: number }[] }[] }
    ).dimensiones.flatMap((d) => d.preguntas.map((p) => p.id));
    for (const id of idsDependientes) {
      expect(visiblesDeNuevo).toContain(id);
    }
  }, 15000);

  it('finaliza el diagnóstico, calcula el puntaje y dispara informe + correo', async () => {
    const res = await request(app.getHttpServer())
      .post(`/encuestas/${token}/finalizar`)
      .expect(201);
    const body = res.body as {
      estado: string;
      madurezGlobalPct: number | null;
    };
    expect(body.estado).toBe('COMPLETADO');
    expect(body.madurezGlobalPct).not.toBeNull();
    expect(claudeMock.generarInforme).toHaveBeenCalled();
    expect(correosMock.avisoEncuestaCompletada).toHaveBeenCalled();
  }, 15000);
});

// Test aislado y determinístico para el cálculo de madurezGlobalPct: replica
// globalScore() del Motor real, que EXCLUYE la dimensión de Cumplimiento
// Legal del promedio (se reporta aparte, no "promedia" con la gestión).
describe('Cálculo de madurezGlobalPct excluye Cumplimiento Legal (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let empresaId: number;

  const claudeMock = {
    generarInforme: jest.fn().mockResolvedValue({
      content: [
        { type: 'text', text: JSON.stringify({ resumenEjecutivo: 'ok' }) },
      ],
    }),
    extraerTexto: (respuesta: { content: { type: string; text: string }[] }) =>
      respuesta.content.find((b) => b.type === 'text')?.text ?? '',
  };
  const correosMock = {
    avisoFormularioCompletado: jest.fn().mockResolvedValue(undefined),
    avisoEncuestaCompletada: jest.fn().mockResolvedValue(undefined),
    avisoLinkContinuacion: jest.fn().mockResolvedValue(undefined),
  };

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
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();
    prisma = app.get(PrismaService);
  }, 15000);

  afterAll(async () => {
    if (empresaId) {
      const diagnosticos = await prisma.diagnostico.findMany({
        where: { empresaId },
      });
      const diagnosticoIds = diagnosticos.map((d) => d.id);
      await prisma.respuestaDiagnostico.deleteMany({
        where: { diagnosticoId: { in: diagnosticoIds } },
      });
      await prisma.dimensionResultado.deleteMany({
        where: { diagnosticoId: { in: diagnosticoIds } },
      });
      await prisma.informeGenerado.deleteMany({
        where: { diagnosticoId: { in: diagnosticoIds } },
      });
      await prisma.diagnostico.deleteMany({ where: { empresaId } });
      await prisma.empresa.delete({ where: { id: empresaId } });
    }
    await app.close();
  });

  it('promedia solo las dimensiones de gestión, no la legal', async () => {
    const empresaRes = await request(app.getHttpServer())
      .post('/empresas')
      .send({
        razonSocial: 'Smoke Test Global Score SpA',
        rut: '76.999.888-2',
        tamano: 'Pequeña',
        sector: 'Servicios',
        rubro: 'QA',
        nTrabajadores: 5,
        contacto: 'QA Bot',
        correo: 'qa2@smoketest.cl',
        telefono: '+56 9 1234 5678',
      })
      .expect(201);
    empresaId = (empresaRes.body as { id: number }).id;

    const diagRes = await request(app.getHttpServer())
      .post(`/encuestas/iniciar?empresaId=${empresaId}`)
      .expect(201);
    const token = (diagRes.body as { tokenContinuacion: string })
      .tokenContinuacion;

    // Marco Estratégico en el máximo (5 -> 100%).
    const preguntaGestion = await prisma.pregunta.findFirstOrThrow({
      where: { tipoRespuesta: 'ESCALA_1_5', dimension: 'Marco Estratégico' },
    });
    await request(app.getHttpServer())
      .post(`/encuestas/${token}/respuestas`)
      .send({ preguntaId: preguntaGestion.id, valorEscala: 5 })
      .expect(201);

    // Cumplimiento Legal en el mínimo (NO_CUMPLE -> 0%). Si se incluyera en
    // el promedio, el global bajaría a 50%; si se excluye, se queda en 100%.
    const preguntaLegal = await prisma.pregunta.findFirstOrThrow({
      where: { tipoRespuesta: 'CUMPLIMIENTO' },
    });
    await request(app.getHttpServer())
      .post(`/encuestas/${token}/respuestas`)
      .send({ preguntaId: preguntaLegal.id, valorCumplimiento: 'NO_CUMPLE' })
      .expect(201);

    const finalizarRes = await request(app.getHttpServer())
      .post(`/encuestas/${token}/finalizar`)
      .expect(201);
    const body = finalizarRes.body as { madurezGlobalPct: string | number };

    expect(Number(body.madurezGlobalPct)).toBe(100);
  }, 15000);
});
