import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { ClaudeService } from '../src/modules/claude/claude.service';
import { CorreosService } from '../src/modules/correos/correos.service';
import { crearUsuarioYLoguear } from './utils/auth-helper';

type ValoresRelleno = {
  escala?: number;
  legal?: 'CUMPLE' | 'NO_CUMPLE' | 'NA';
};
interface PreguntaProgreso {
  id: number;
  tipoRespuesta: 'ESCALA_1_5' | 'CUMPLIMIENTO' | 'FACTUAL';
  tipoFactual: 'BOOLEANO' | 'SELECCION' | 'NUMERICO' | null;
  opciones: string[];
  respondida: boolean;
}
interface ProgresoResp {
  dimensiones: { preguntas: PreguntaProgreso[] }[];
}

function payloadDe(p: PreguntaProgreso, valores: ValoresRelleno) {
  if (p.tipoRespuesta === 'ESCALA_1_5')
    return { valorEscala: valores.escala ?? 5 };
  if (p.tipoRespuesta === 'CUMPLIMIENTO')
    return { valorCumplimiento: valores.legal ?? 'CUMPLE' };
  if (p.tipoFactual === 'SELECCION')
    return { valorFactual: p.opciones[0] ?? 'N/A' };
  if (p.tipoFactual === 'NUMERICO') return { valorFactual: '1' };
  return { valorFactual: 'Sí' };
}

// Copia de responderTodo() de encuestas.e2e-spec.ts (no se comparte helper
// entre specs en este proyecto todavía): responde todas las preguntas
// visibles, iterando porque cada respuesta puede revelar preguntas nuevas.
async function responderTodo(
  app: INestApplication<App>,
  token: string,
  valores: ValoresRelleno = {},
) {
  for (let i = 0; i < 15; i++) {
    const prog = (
      await request(app.getHttpServer()).get(`/encuestas/${token}/progreso`)
    ).body as ProgresoResp;
    const pendientes = prog.dimensiones
      .flatMap((d) => d.preguntas)
      .filter((p) => !p.respondida);
    if (pendientes.length === 0) return;
    for (let j = 0; j < pendientes.length; j += 20) {
      const lote = pendientes.slice(j, j + 20);
      await Promise.all(
        lote.map((p) =>
          request(app.getHttpServer())
            .post(`/encuestas/${token}/respuestas`)
            .send({ preguntaId: p.id, ...payloadDe(p, valores) }),
        ),
      );
    }
  }
}

// El "camino dorado" completo, de punta a punta, con la misma empresa en
// cada paso (las specs de cada módulo lo prueban por separado, con fixtures
// propias; acá se encadenan sobre un solo lead real para agarrar bugs de
// integración entre pasos que un test aislado no ve):
//
// 1. Crear empresa (captación pública)
// 2. Completar el diagnóstico (194 preguntas, gates incluidos) y finalizar
// 3. Pedir el Plan de Acción desde Resultados (público, por token)
// 4. Admin convierte la empresa en ClienteSuite
// 5. Admin invita; el cliente activa su cuenta con su propia contraseña
// 6. El cliente hace login y accede a su propio ClienteSuite
//
// Corre contra Aiven (no hay BD de test separada) y limpia todo al final.
// Claude y Correos van mockeados (sin API key real ni SMTP real).
describe('Camino dorado: empresa -> diagnóstico -> solicitud -> ClienteSuite -> login (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let empresaId: number;
  let diagnosticoToken: string;
  let clienteSuiteId: number;
  let adminToken: string;

  const adminCorreo = 'admin-flujo-smoke@ppthr.cl';
  const empresaCorreo = 'qa-flujo@smoketest.cl';
  const passwordCliente = 'Clave-del-cliente-1';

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
    avisoSolicitudPlan: jest.fn().mockResolvedValue(undefined),
    invitacionCuenta: jest.fn().mockResolvedValue(undefined),
    avisoInformeActivado: jest.fn().mockResolvedValue(undefined),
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
    adminToken = await crearUsuarioYLoguear(app, adminCorreo, 'ADMIN');
  }, 15000);

  afterAll(async () => {
    await prisma.usuario.deleteMany({
      where: { correo: { in: [adminCorreo, empresaCorreo] } },
    });
    if (clienteSuiteId) {
      await prisma.clienteSuite.deleteMany({ where: { id: clienteSuiteId } });
    }
    if (empresaId) {
      const diagnosticos = await prisma.diagnostico.findMany({
        where: { empresaId },
      });
      const diagnosticoIds = diagnosticos.map((d) => d.id);
      await prisma.informeGenerado.deleteMany({
        where: { diagnosticoId: { in: diagnosticoIds } },
      });
      await prisma.respuestaDiagnostico.deleteMany({
        where: { diagnosticoId: { in: diagnosticoIds } },
      });
      await prisma.dimensionResultado.deleteMany({
        where: { diagnosticoId: { in: diagnosticoIds } },
      });
      await prisma.solicitud.deleteMany({ where: { empresaId } });
      await prisma.diagnostico.deleteMany({ where: { empresaId } });
      await prisma.empresa.deleteMany({ where: { id: empresaId } });
    }
    await app.close();
  });

  it('1. crea la empresa (captación pública)', async () => {
    const res = await request(app.getHttpServer())
      .post('/empresas')
      .send({
        razonSocial: 'Smoke Flujo Completo SpA',
        aceptoPrivacidad: true,
        versionPolitica: 'test',
        rut: '76.999.888-9',
        tamano: 'Pequeña',
        sector: 'Servicios',
        rubro: 'QA',
        nTrabajadores: 5,
        contacto: 'QA Bot',
        correo: empresaCorreo,
        telefono: '+56 9 1234 5678',
        region: 'Metropolitana',
      })
      .expect(201);
    const empresaBody = res.body as {
      id: number;
      diagnostico: { tokenContinuacion: string };
    };
    empresaId = empresaBody.id;
    // El diagnóstico viene creado en la misma respuesta (ya no hay ruta
    // pública POST /encuestas/iniciar).
    diagnosticoToken = empresaBody.diagnostico.tokenContinuacion;
    expect(empresaId).toBeDefined();
  });

  it('2. completa el diagnóstico de las 9 dimensiones', async () => {
    await responderTodo(app, diagnosticoToken);

    const fin = await request(app.getHttpServer())
      .post(`/encuestas/${diagnosticoToken}/finalizar`)
      .expect(201);
    const body = fin.body as {
      estado: string;
      madurezGlobalPct: number | null;
    };
    expect(body.estado).toBe('COMPLETADO');
    expect(body.madurezGlobalPct).not.toBeNull();
  }, 180000);

  it('3. pide el Plan de Acción desde la pantalla de Resultados', async () => {
    await request(app.getHttpServer())
      .post('/solicitudes/publica')
      .send({ token: diagnosticoToken, tipoServicio: 'PLAN_ACCION' })
      .expect(201);

    const solicitud = await prisma.solicitud.findFirst({
      where: { empresaId, tipoServicio: 'PLAN_ACCION' },
      orderBy: { id: 'desc' },
    });
    expect(solicitud?.estado).toBe('SOLICITADO');
    expect(Number(solicitud?.montoUf)).toBe(1);
    expect(correosMock.avisoSolicitudPlan).toHaveBeenCalled();
  });

  it('4. el admin convierte la empresa en ClienteSuite', async () => {
    const res = await request(app.getHttpServer())
      .post('/clientes-suite')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ empresaId })
      .expect(201);
    const body = res.body as { id: number; correo: string };
    clienteSuiteId = body.id;
    expect(body.correo).toBe(empresaCorreo);
  });

  it('5. el admin invita y el cliente activa su cuenta con su propia contraseña', async () => {
    await request(app.getHttpServer())
      .post('/usuarios/invitar')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ clienteSuiteId })
      .expect(201);
    expect(correosMock.invitacionCuenta).toHaveBeenCalled();

    const usuario = await prisma.usuario.findFirstOrThrow({
      where: { clienteSuiteId },
    });
    expect(usuario.passwordHash).toBeNull();

    await request(app.getHttpServer())
      .get(`/usuarios/activacion/${usuario.tokenActivacion}`)
      .expect(200);

    await request(app.getHttpServer())
      .post('/usuarios/activar')
      .send({ token: usuario.tokenActivacion, password: passwordCliente })
      .expect(201);
  });

  it('6. el cliente hace login y ve su propio ClienteSuite', async () => {
    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ correo: empresaCorreo, password: passwordCliente })
      .expect(201);
    const clienteToken = (login.body as { accessToken: string }).accessToken;
    expect(clienteToken).toBeDefined();

    const cs = await request(app.getHttpServer())
      .get(`/clientes-suite/${clienteSuiteId}`)
      .set('Authorization', `Bearer ${clienteToken}`)
      .expect(200);
    const body = cs.body as {
      razonSocial: string;
      empresa: { diagnosticos: { estado: string }[] };
    };
    expect(body.razonSocial).toBe('Smoke Flujo Completo SpA');
    expect(
      body.empresa.diagnosticos.some((d) => d.estado === 'COMPLETADO'),
    ).toBe(true);
  });
});
