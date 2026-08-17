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
import { limpiarEmpresa, borrarEmpresaPorRut } from './utils/limpieza';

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

// finalizar() ya no espera (await) el informe/correo antes de responder (ver
// EncuestasService.generarInformeYAvisar) — corren en segundo plano para no
// bloquear la respuesta HTTP si Claude está lento/sobrecargado. Los tests que
// verifican que se dispararon necesitan esperarlos por fuera.
async function esperarHasta(
  predicado: () => boolean,
  timeoutMs = 5000,
  intervaloMs = 100,
) {
  const limite = Date.now() + timeoutMs;
  while (!predicado() && Date.now() < limite) {
    await new Promise((r) => setTimeout(r, intervaloMs));
  }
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

// Responde TODAS las preguntas visibles, iterando porque cada respuesta puede
// revelar preguntas nuevas por los gates. No exige 201 en cada POST: un gate
// puede ocultar una pregunta a mitad de camino; corta al llegar al 100%.
async function responderTodo(
  app: INestApplication<App>,
  token: string,
  valores: ValoresRelleno = {},
) {
  for (let i = 0; i < 15; i++) {
    const prog = (
      await request(app.getHttpServer())
        .get('/encuestas/diagnostico/progreso')
        .set('X-Ppthr-Token', token)
    ).body as ProgresoResp;
    const pendientes = prog.dimensiones
      .flatMap((d) => d.preguntas)
      .filter((p) => !p.respondida);
    if (pendientes.length === 0) return;
    // En lotes paralelos: contra Aiven, secuencial (~137 POST) tardaba minutos.
    // No exigimos 201 por POST (un gate puede ocultar una pregunta a mitad).
    for (let j = 0; j < pendientes.length; j += 20) {
      const lote = pendientes.slice(j, j + 20);
      await Promise.all(
        lote.map((p) =>
          request(app.getHttpServer())
            .post('/encuestas/diagnostico/respuestas')
            .set('X-Ppthr-Token', token)
            .send({ preguntaId: p.id, ...payloadDe(p, valores) }),
        ),
      );
    }
  }
}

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
    parsearJsonInforme: (texto: string) => JSON.parse(texto) as unknown,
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
    configurarApp(app);
    await app.init();
    // Escuchando de verdad ANTES de los tests. Si el servidor no escucha,
    // supertest lo levanta y lo cierra en CADA peticion: con Promise.all la
    // primera en terminar lo cerraba y mataba las otras en vuelo, que es el
    // `read ECONNRESET` que salia solo en CI (depende de milisegundos).
    await app.listen(0);

    prisma = app.get(PrismaService);
    await borrarEmpresaPorRut(prisma, '76.999.805-5');
  }, 30000);

  afterAll(async () => {
    await limpiarEmpresa(prisma, empresaId);
    await app.close();
  });

  it('crea una empresa', async () => {
    const res = await request(app.getHttpServer())
      .post('/empresas')
      .send({
        razonSocial: 'Smoke Test SpA',
        aceptoPrivacidad: true,
        versionPolitica: VERSION_POLITICA_VIGENTE,
        rut: '76.999.805-5',
        tamano: 'Pequeña',
        sector: 'Servicios',
        rubro: 'QA',
        nTrabajadores: 5,
        contacto: 'QA Bot',
        correo: 'qa@smoketest.cl',
        telefono: '+56 9 1234 5678',
        region: 'Metropolitana',
      })
      .expect(201);
    const empresaBody = res.body as {
      id: number;
      diagnostico: { tokenContinuacion: string; estado: string };
    };
    empresaId = empresaBody.id;
    token = empresaBody.diagnostico.tokenContinuacion;
    expect(empresaId).toBeDefined();
  });

  it('el diagnóstico nace INICIADO junto con la empresa', () => {
    // Ya no hay ruta pública para iniciarlo: POST /empresas lo crea y lo
    // devuelve en la misma respuesta (ver EmpresasService.create).
    expect(token).toBeDefined();
  });

  it('el progreso trae las preguntas visibles del banco, ninguna respondida', async () => {
    // El banco tiene 194 preguntas, pero 57 arrancan ocultas (gates
    // MOSTRAR_SI que dependen de una pregunta madre sin responder todavía)
    // -> 137 visibles antes de contestar nada.
    const res = await request(app.getHttpServer())
      .get('/encuestas/diagnostico/progreso')
      .set('X-Ppthr-Token', token)
      .expect(200);
    const body = res.body as {
      totalPreguntas: number;
      totalRespondidas: number;
    };
    expect(body.totalPreguntas).toBe(137);
    expect(body.totalRespondidas).toBe(0);
  });

  it('rechaza guardar valorCumplimiento en una pregunta de escala 1-5', async () => {
    // Sin gate, para no depender de otra respuesta ni interferir con el test
    // de gates de más abajo. Sin fijar estiloEscala: desde ago-2026 el banco
    // entero es Sí/Parcial/No, y la validación "esta pregunta solo acepta
    // valorEscala" aplica igual a los dos estilos.
    const pregunta = await prisma.pregunta.findFirstOrThrow({
      where: {
        tipoRespuesta: 'ESCALA_1_5',
        preguntaCondicionId: null,
      },
    });
    await request(app.getHttpServer())
      .post('/encuestas/diagnostico/respuestas')
      .set('X-Ppthr-Token', token)
      .send({ preguntaId: pregunta.id, valorCumplimiento: 'CUMPLE' })
      .expect(400);
  });

  it('rechaza guardar valorEscala en una pregunta de cumplimiento', async () => {
    const pregunta = await prisma.pregunta.findFirstOrThrow({
      where: { tipoRespuesta: 'CUMPLIMIENTO' },
    });
    await request(app.getHttpServer())
      .post('/encuestas/diagnostico/respuestas')
      .set('X-Ppthr-Token', token)
      .send({ preguntaId: pregunta.id, valorEscala: 3 })
      .expect(400);
  });

  // Pedido de Patricio (ago-2026): "Parcial" dejó de ser un alias de "No
  // aplica". Ahora PARCIAL cuenta como incumplimiento (es brecha y suma
  // multa) y NA no penaliza. Antes ambos se guardaban como NA y no sumaban.
  it('PARCIAL en una pregunta legal cuenta como brecha; NA no', async () => {
    const conParcial = await prisma.pregunta.findFirstOrThrow({
      where: {
        tipoRespuesta: 'CUMPLIMIENTO',
        permiteNoAplica: false,
        preguntaCondicionId: null,
      },
    });
    const parcial = await request(app.getHttpServer())
      .post('/encuestas/diagnostico/respuestas')
      .set('X-Ppthr-Token', token)
      .send({ preguntaId: conParcial.id, valorCumplimiento: 'PARCIAL' })
      .expect(201);
    expect((parcial.body as { esBrecha: boolean }).esBrecha).toBe(true);
    expect((parcial.body as { esFortaleza: boolean }).esFortaleza).toBe(false);

    const conNoAplica = await prisma.pregunta.findFirstOrThrow({
      where: {
        tipoRespuesta: 'CUMPLIMIENTO',
        permiteNoAplica: true,
        preguntaCondicionId: null,
      },
    });
    const na = await request(app.getHttpServer())
      .post('/encuestas/diagnostico/respuestas')
      .set('X-Ppthr-Token', token)
      .send({ preguntaId: conNoAplica.id, valorCumplimiento: 'NA' })
      .expect(201);
    expect((na.body as { esBrecha: boolean }).esBrecha).toBe(false);
    expect((na.body as { esFortaleza: boolean }).esFortaleza).toBe(false);
  });

  it('guarda una respuesta de escala válida y la marca como brecha', async () => {
    // Igual que arriba: se toma una ESCALA_1_5 sin gate (hoy todas las que
    // quedan sin gate son SI_PARCIAL_NO) y se manda 0, que es válido en los
    // dos estilos y cae en el tramo de brecha (<= 2).
    const pregunta = await prisma.pregunta.findFirstOrThrow({
      where: {
        tipoRespuesta: 'ESCALA_1_5',
        estiloEscala: 'SI_PARCIAL_NO',
        preguntaCondicionId: null,
      },
    });
    const res = await request(app.getHttpServer())
      .post('/encuestas/diagnostico/respuestas')
      .set('X-Ppthr-Token', token)
      .send({ preguntaId: pregunta.id, valorEscala: 0 })
      .expect(201);
    const body = res.body as { esBrecha: boolean };
    expect(body.esBrecha).toBe(true);
  });

  it('Sí/Parcial/No solo acepta 0/3/5 y clasifica brecha/fortaleza igual que escala', async () => {
    // preguntaCondicionId: null para asegurar que esté siempre visible
    // (sin depender de otro gate) y no pisar el fixture del test de gates.
    const pregunta = await prisma.pregunta.findFirstOrThrow({
      where: {
        tipoRespuesta: 'ESCALA_1_5',
        estiloEscala: 'SI_PARCIAL_NO',
        preguntaCondicionId: null,
      },
    });

    // Fuera del set permitido para este estilo: Sí/Parcial/No solo acepta
    // 0, 3 y 5.
    await request(app.getHttpServer())
      .post('/encuestas/diagnostico/respuestas')
      .set('X-Ppthr-Token', token)
      .send({ preguntaId: pregunta.id, valorEscala: 1 })
      .expect(400);

    // No = 0 -> brecha.
    const resNo = await request(app.getHttpServer())
      .post('/encuestas/diagnostico/respuestas')
      .set('X-Ppthr-Token', token)
      .send({ preguntaId: pregunta.id, valorEscala: 0 })
      .expect(201);
    expect((resNo.body as { esBrecha: boolean }).esBrecha).toBe(true);

    // Parcial = 3 -> ni brecha ni fortaleza.
    const resParcial = await request(app.getHttpServer())
      .post('/encuestas/diagnostico/respuestas')
      .set('X-Ppthr-Token', token)
      .send({ preguntaId: pregunta.id, valorEscala: 3 })
      .expect(201);
    const bodyParcial = resParcial.body as {
      esBrecha: boolean;
      esFortaleza: boolean;
    };
    expect(bodyParcial.esBrecha).toBe(false);
    expect(bodyParcial.esFortaleza).toBe(false);

    // Sí = 5 -> fortaleza.
    const resSi = await request(app.getHttpServer())
      .post('/encuestas/diagnostico/respuestas')
      .set('X-Ppthr-Token', token)
      .send({ preguntaId: pregunta.id, valorEscala: 5 })
      .expect(201);
    expect((resSi.body as { esFortaleza: boolean }).esFortaleza).toBe(true);
  });

  it('el gate real (MOSTRAR_SI) oculta por defecto y muestra al responder Sí', async () => {
    // Control es una pregunta Sí/Parcial/No (estiloEscala SI_PARCIAL_NO):
    // Sí=5, Parcial=3, No=0. Sus 3 dependientes solo se muestran si
    // respondiste "5" (gateValores: ["5"]) — antes de eso quedan ocultas.
    const control = await prisma.pregunta.findFirstOrThrow({
      where: {
        dimension: 'Estructura Organizacional',
        texto: '¿Existen descriptores/perfiles de cargo escritos?',
      },
    });
    expect(control.estiloEscala).toBe('SI_PARCIAL_NO');
    const dependientes = await prisma.pregunta.findMany({
      where: { preguntaCondicionId: control.id },
    });
    expect(dependientes.length).toBe(3);

    const idsDependientes = dependientes.map((d) => d.id);
    const progresoAntes = await request(app.getHttpServer())
      .get('/encuestas/diagnostico/progreso')
      .set('X-Ppthr-Token', token)
      .expect(200);
    const visiblesAntes = (
      progresoAntes.body as { dimensiones: { preguntas: { id: number }[] }[] }
    ).dimensiones.flatMap((d) => d.preguntas.map((p) => p.id));
    for (const id of idsDependientes) {
      expect(visiblesAntes).not.toContain(id);
    }

    // Responder "0" (No) en la pregunta de control: las dependientes siguen ocultas.
    await request(app.getHttpServer())
      .post('/encuestas/diagnostico/respuestas')
      .set('X-Ppthr-Token', token)
      .send({ preguntaId: control.id, valorEscala: 0 })
      .expect(201);

    const progresoNo = await request(app.getHttpServer())
      .get('/encuestas/diagnostico/progreso')
      .set('X-Ppthr-Token', token)
      .expect(200);
    const visiblesNo = (
      progresoNo.body as { dimensiones: { preguntas: { id: number }[] }[] }
    ).dimensiones.flatMap((d) => d.preguntas.map((p) => p.id));
    for (const id of idsDependientes) {
      expect(visiblesNo).not.toContain(id);
    }

    // No se puede responder una pregunta oculta por un gate.
    await request(app.getHttpServer())
      .post('/encuestas/diagnostico/respuestas')
      .set('X-Ppthr-Token', token)
      .send({ preguntaId: idsDependientes[0], valorEscala: 5 })
      .expect(400);

    // Responder "5" (Sí) en la de control las muestra.
    await request(app.getHttpServer())
      .post('/encuestas/diagnostico/respuestas')
      .set('X-Ppthr-Token', token)
      .send({ preguntaId: control.id, valorEscala: 5 })
      .expect(201);

    const progresoSi = await request(app.getHttpServer())
      .get('/encuestas/diagnostico/progreso')
      .set('X-Ppthr-Token', token)
      .expect(200);
    const visiblesSi = (
      progresoSi.body as { dimensiones: { preguntas: { id: number }[] }[] }
    ).dimensiones.flatMap((d) => d.preguntas.map((p) => p.id));
    for (const id of idsDependientes) {
      expect(visiblesSi).toContain(id);
    }
  }, 15000);

  it('rechaza finalizar una encuesta incompleta con el detalle de lo que falta', async () => {
    const res = await request(app.getHttpServer())
      .post('/encuestas/diagnostico/finalizar')
      .set('X-Ppthr-Token', token)
      .expect(400);
    // El detalle viaja dentro de `message`: HttpExceptionFilter envuelve toda
    // respuesta de error en { statusCode, timestamp, message }. Hasta ago-2026
    // este test leía `body.faltan` al nivel superior — una forma que solo
    // existía acá, porque los specs armaban la app sin el filtro global.
    const body = res.body as {
      message: { faltan: number; porDimension: Record<string, number> };
    };
    expect(body.message.faltan).toBeGreaterThan(0);
    expect(Object.keys(body.message.porDimension).length).toBeGreaterThan(0);
  }, 30000);

  it('finaliza el diagnóstico, calcula el puntaje y dispara informe + correo', async () => {
    await responderTodo(app, token);
    const res = await request(app.getHttpServer())
      .post('/encuestas/diagnostico/finalizar')
      .set('X-Ppthr-Token', token)
      .expect(201);
    const body = res.body as {
      estado: string;
      madurezGlobalPct: number | null;
    };
    expect(body.estado).toBe('COMPLETADO');
    expect(body.madurezGlobalPct).not.toBeNull();
    // Informe y correo corren en segundo plano (no bloquean la respuesta) —
    // esperar a que el mock los reciba en vez de asumir que ya pasó. Aunque
    // Claude está mockeado, construirDatosDeterministas() igual hace varias
    // consultas reales a Aiven + un fetch a mindicador.cl (UTM, timeout 3s) y
    // el PDF se renderiza de verdad — 5s no alcanzaba en la práctica.
    await esperarHasta(
      () => correosMock.avisoEncuestaCompletada.mock.calls.length > 0,
      30000,
    );
    expect(claudeMock.generarInforme).toHaveBeenCalled();
    expect(correosMock.avisoEncuestaCompletada).toHaveBeenCalled();
  }, 180000);

  // POST /encuestas/iniciar era público y recibía ?empresaId=N: cualquiera
  // podía crear diagnósticos a nombre de empresas ajenas y dispararles el
  // correo con el link de continuación. Ahora exige sesión y deduce la empresa
  // del JWT.
  it('rechaza sin sesión el inicio de un diagnóstico (era el agujero público)', async () => {
    await request(app.getHttpServer())
      .post(`/encuestas/iniciar?empresaId=${empresaId}`)
      .expect(401);
  });

  // El botón "Rehacer diagnóstico" de Resultados sigue siendo público, pero
  // autorizado por el token de un diagnóstico previo de la misma empresa.
  it('rehacer crea otro diagnóstico para la misma empresa usando el token', async () => {
    // Se cierra el diagnóstico a mano en vez de confiar en que el test de
    // "finalizar" lo dejó cerrado. Es lo que hacía fallar esto en CI: allí la
    // base arranca vacía y si ese test se cae —o simplemente cambia de orden—
    // el diagnóstico sigue INICIADO, la guarda de PT-08 devuelve ESE mismo, y
    // el test acusaba de roto un comportamiento que es justo el deseado.
    await prisma.diagnostico.update({
      where: { tokenContinuacion: token },
      data: { estado: 'COMPLETADO' },
    });

    const res = await request(app.getHttpServer())
      .post('/encuestas/diagnostico/rehacer')
      .set('X-Ppthr-Token', token)
      .expect(201);
    const nuevo = res.body as {
      tokenContinuacion: string;
      empresaId: number;
      estado: string;
    };
    expect(nuevo.empresaId).toBe(empresaId);
    expect(nuevo.estado).toBe('INICIADO');
    expect(nuevo.tokenContinuacion).not.toBe(token);

    // PT-08 · amplificación de correos (H-04). Cada llamada creaba una fila Y
    // mandaba un correo al titular; con el límite global de 100/min, quien
    // tuviera el token podía generarle 100 diagnósticos y 100 correos por
    // minuto a la empresa. Ahora, si ya hay uno abierto, se devuelve ESE: ni
    // fila nueva ni correo.
    //
    // Va dentro de este test y no en uno aparte a propósito: la ruta está
    // limitada a 3/hora y un test suelto se comía la cuota de los demás — que
    // es, de paso, la comprobación de que ese límite existe.
    const repetida = await request(app.getHttpServer())
      .post('/encuestas/diagnostico/rehacer')
      .set('X-Ppthr-Token', token)
      .expect(201);
    expect((repetida.body as { id: number }).id).toBe(
      (nuevo as unknown as { id: number }).id,
    );

    await prisma.diagnostico.deleteMany({
      where: { tokenContinuacion: nuevo.tokenContinuacion },
    });
  });

  it('rehacer con un token inexistente da 404', async () => {
    await request(app.getHttpServer())
      .post('/encuestas/diagnostico/rehacer')
      .set('X-Ppthr-Token', 'token-que-no-existe')
      .expect(404);
  });

  // ─── H-05 · ciclo de vida del token de continuación ──────────────────────
  it('un token caducado deja de servir, con el mismo 404 que uno inexistente', async () => {
    // El token no tenía caducidad: el enlace vive para siempre en el buzón del
    // cliente (el correo pide "guarda este correo"), así que un reenvío interno
    // o un buzón comprometido daban acceso indefinido a datos personales.
    const diag = await prisma.diagnostico.findFirstOrThrow({
      where: { tokenContinuacion: token },
    });
    const expiraOriginal = diag.tokenExpira;

    await prisma.diagnostico.update({
      where: { id: diag.id },
      data: { tokenExpira: new Date(Date.now() - 1000) },
    });

    const caducado = await request(app.getHttpServer())
      .get('/encuestas/diagnostico')
      .set('X-Ppthr-Token', token)
      .expect(404);
    const inexistente = await request(app.getHttpServer())
      .get('/encuestas/diagnostico')
      .set('X-Ppthr-Token', '00000000-0000-4000-8000-000000000000')
      .expect(404);
    // Mismo mensaje: distinguirlos confirmaría que ese diagnóstico existe.
    expect((caducado.body as { message: unknown }).message).toEqual(
      (inexistente.body as { message: unknown }).message,
    );

    await prisma.diagnostico.update({
      where: { id: diag.id },
      data: { tokenExpira: expiraOriginal },
    });
  });

  it('un token revocado tampoco sirve, ni para generar solicitudes', async () => {
    const diag = await prisma.diagnostico.findFirstOrThrow({
      where: { tokenContinuacion: token },
    });
    await prisma.diagnostico.update({
      where: { id: diag.id },
      data: { tokenRevocadoEn: new Date() },
    });

    await request(app.getHttpServer())
      .get('/encuestas/diagnostico')
      .set('X-Ppthr-Token', token)
      .expect(404);

    // La misma puerta tiene que cerrarse en solicitudes: ahí el token autoriza
    // crear un compromiso comercial A NOMBRE de la empresa.
    await request(app.getHttpServer())
      .post('/solicitudes/publica')
      .send({ token, tipoServicio: 'PLAN_ACCION' })
      .expect(404);

    await prisma.diagnostico.update({
      where: { id: diag.id },
      data: { tokenRevocadoEn: null },
    });
  });

  it('un diagnóstico nuevo nace con fecha de caducidad', async () => {
    const diag = await prisma.diagnostico.findFirstOrThrow({
      where: { tokenContinuacion: token },
    });
    expect(diag.tokenExpira).not.toBeNull();
    // ~90 días: se comprueba la magnitud, no el milisegundo.
    const dias =
      (diag.tokenExpira!.getTime() - diag.createdAt.getTime()) / 86_400_000;
    expect(dias).toBeGreaterThan(89);
    expect(dias).toBeLessThan(91);
  });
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
    parsearJsonInforme: (texto: string) => JSON.parse(texto) as unknown,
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
    configurarApp(app);
    await app.init();
    // Escuchando de verdad ANTES de los tests. Si el servidor no escucha,
    // supertest lo levanta y lo cierra en CADA peticion: con Promise.all la
    // primera en terminar lo cerraba y mataba las otras en vuelo, que es el
    // `read ECONNRESET` que salia solo en CI (depende de milisegundos).
    await app.listen(0);
    prisma = app.get(PrismaService);
  }, 15000);

  afterAll(async () => {
    await limpiarEmpresa(prisma, empresaId);
    await app.close();
  });

  it('promedia solo las dimensiones de gestión, no la legal', async () => {
    const empresaRes = await request(app.getHttpServer())
      .post('/empresas')
      .send({
        razonSocial: 'Smoke Test Global Score SpA',
        aceptoPrivacidad: true,
        versionPolitica: VERSION_POLITICA_VIGENTE,
        rut: '76.999.806-3',
        tamano: 'Pequeña',
        sector: 'Servicios',
        rubro: 'QA',
        nTrabajadores: 5,
        contacto: 'QA Bot',
        correo: 'qa2@smoketest.cl',
        telefono: '+56 9 1234 5678',
        region: 'Metropolitana',
      })
      .expect(201);
    const empresaBody = empresaRes.body as {
      id: number;
      diagnostico: { tokenContinuacion: string };
    };
    empresaId = empresaBody.id;
    const token = empresaBody.diagnostico.tokenContinuacion;

    // Una dimensión de gestión en el máximo (5 -> 100%). Sin gate, para no
    // depender de otra respuesta previa. Sin fijar estiloEscala: 5 es el
    // máximo válido en los dos estilos.
    const preguntaGestion = await prisma.pregunta.findFirstOrThrow({
      where: {
        tipoRespuesta: 'ESCALA_1_5',
        preguntaCondicionId: null,
      },
    });
    await request(app.getHttpServer())
      .post('/encuestas/diagnostico/respuestas')
      .set('X-Ppthr-Token', token)
      .send({ preguntaId: preguntaGestion.id, valorEscala: 5 })
      .expect(201);

    // Cumplimiento Legal en el mínimo (NO_CUMPLE -> 0%). Si se incluyera en
    // el promedio, el global bajaría a 50%; si se excluye, se queda en 100%.
    const preguntaLegal = await prisma.pregunta.findFirstOrThrow({
      where: { tipoRespuesta: 'CUMPLIMIENTO' },
    });
    await request(app.getHttpServer())
      .post('/encuestas/diagnostico/respuestas')
      .set('X-Ppthr-Token', token)
      .send({ preguntaId: preguntaLegal.id, valorCumplimiento: 'NO_CUMPLE' })
      .expect(201);

    // Completa el resto con el mismo criterio (gestión al máximo, legal en
    // NO_CUMPLE) para poder finalizar. El global debe seguir en 100: todas las
    // dimensiones de gestión quedan en 100% y la legal se excluye del promedio.
    await responderTodo(app, token, { escala: 5, legal: 'NO_CUMPLE' });

    const finalizarRes = await request(app.getHttpServer())
      .post('/encuestas/diagnostico/finalizar')
      .set('X-Ppthr-Token', token)
      .expect(201);
    const body = finalizarRes.body as { madurezGlobalPct: string | number };

    expect(Number(body.madurezGlobalPct)).toBe(100);
  }, 180000);
});

// Multa implícita (ver EncuestasService.obtenerProgreso): preguntas de
// Cumplimiento Legal ocultas por un gate OCULTAR_SI porque su control quedó
// en "No cumple" (ej. sin RIOHS no se puede depositarlo, entregarlo, etc.)
// no tienen RespuestaDiagnostico propia, pero su multa igual debe sumar en
// la exposición total.
describe('Multa implícita de preguntas ocultas por gate (e2e)', () => {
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
    parsearJsonInforme: (texto: string) => JSON.parse(texto) as unknown,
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
    configurarApp(app);
    await app.init();
    // Escuchando de verdad ANTES de los tests. Si el servidor no escucha,
    // supertest lo levanta y lo cierra en CADA peticion: con Promise.all la
    // primera en terminar lo cerraba y mataba las otras en vuelo, que es el
    // `read ECONNRESET` que salia solo en CI (depende de milisegundos).
    await app.listen(0);
    prisma = app.get(PrismaService);
  }, 15000);

  afterAll(async () => {
    await limpiarEmpresa(prisma, empresaId);
    await app.close();
  });

  it('suma la multa de las preguntas que el gate de RIOHS oculta al responder "No cumple"', async () => {
    const empresaRes = await request(app.getHttpServer())
      .post('/empresas')
      .send({
        razonSocial: 'Smoke Test Multa Implicita SpA',
        aceptoPrivacidad: true,
        versionPolitica: VERSION_POLITICA_VIGENTE,
        rut: '76.999.807-1',
        tamano: 'Pequeña',
        sector: 'Servicios',
        rubro: 'QA',
        nTrabajadores: 5,
        contacto: 'QA Bot',
        correo: 'qa3@smoketest.cl',
        telefono: '+56 9 1234 5678',
        region: 'Metropolitana',
      })
      .expect(201);
    const empresaBody = empresaRes.body as {
      id: number;
      diagnostico: { tokenContinuacion: string };
    };
    empresaId = empresaBody.id;
    const token = empresaBody.diagnostico.tokenContinuacion;

    const riohs = await prisma.pregunta.findFirstOrThrow({
      where: {
        dimension: 'Cumplimiento Legal y Fiscalización',
        texto: {
          contains: 'Existe Reglamento Interno de Orden, Higiene y Seguridad',
        },
      },
    });
    const dependientes = await prisma.pregunta.findMany({
      where: {
        preguntaCondicionId: riohs.id,
        gateTipo: 'OCULTAR_SI',
        gateValores: { has: 'no_cumple' },
      },
    });
    // RIOHS depositado/copia firmada/actualizado Ley Karin/procedimiento de
    // investigación + el procedimiento de reclamo por igualdad de
    // remuneraciones (pregunta 56, agregada después) dependen de esta.
    expect(dependientes.length).toBe(5);
    const minEsperado = dependientes.reduce(
      (s, p) => s + (p.multaUtmMin ?? 0),
      0,
    );
    const maxEsperado = dependientes.reduce(
      (s, p) => s + (p.multaUtmMax ?? 0),
      0,
    );

    // Antes de responder "No cumple": nada implícito todavía, y las 4
    // dependientes están visibles (OCULTAR_SI sin respuesta = visible).
    const antes = (
      await request(app.getHttpServer())
        .get('/encuestas/diagnostico/progreso')
        .set('X-Ppthr-Token', token)
        .expect(200)
    ).body as {
      multaImplicita: { min: number; max: number };
      dimensiones: { preguntas: { id: number }[] }[];
    };
    expect(antes.multaImplicita).toEqual({ min: 0, max: 0 });
    const idsVisiblesAntes = antes.dimensiones.flatMap((d) =>
      d.preguntas.map((p) => p.id),
    );
    for (const dep of dependientes) {
      expect(idsVisiblesAntes).toContain(dep.id);
    }

    await request(app.getHttpServer())
      .post('/encuestas/diagnostico/respuestas')
      .set('X-Ppthr-Token', token)
      .send({ preguntaId: riohs.id, valorCumplimiento: 'NO_CUMPLE' })
      .expect(201);

    const despues = (
      await request(app.getHttpServer())
        .get('/encuestas/diagnostico/progreso')
        .set('X-Ppthr-Token', token)
        .expect(200)
    ).body as {
      multaImplicita: { min: number; max: number };
      dimensiones: { preguntas: { id: number }[] }[];
    };
    expect(despues.multaImplicita).toEqual({
      min: minEsperado,
      max: maxEsperado,
    });
    const idsVisiblesDespues = despues.dimensiones.flatMap((d) =>
      d.preguntas.map((p) => p.id),
    );
    for (const dep of dependientes) {
      expect(idsVisiblesDespues).not.toContain(dep.id);
    }
  }, 30000);
});
