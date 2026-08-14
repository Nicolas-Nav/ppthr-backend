import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { VERSION_POLITICA_VIGENTE } from '../src/common/politica';
import { configurarApp } from '../src/common/configurar-app';
import { PrismaService } from '../src/prisma/prisma.service';
import { crearUsuarioYLoguear } from './utils/auth-helper';
import { borrarEmpresaPorRut } from './utils/limpieza';

/**
 * Matriz de autorización — pruebas PT-01, PT-02, PT-03, PT-04, PT-06, PT-09 y
 * PT-13 del análisis de seguridad (§7).
 *
 * El resto de los specs prueban que cada módulo HACE lo suyo; este prueba que
 * NO hace lo que no debe. Se agrupan acá a propósito: el aislamiento entre
 * clientes es una propiedad del sistema entero, no de un módulo, y repartida
 * en un 401 suelto por archivo nadie ve si queda un hueco.
 *
 * Se montan dos inquilinos completos (A y B) porque la mitad de estas
 * comprobaciones no se pueden escribir con uno solo.
 *
 * Fuera de alcance a propósito:
 * - PT-05 (rate limiting): agotar el límite dejaría en 429 a los specs que
 *   corran después, porque el contador es por IP y el proceso es el mismo.
 * - PT-04 en su parte de latencia: medir tiempos en CI es una fuente de
 *   falsos rojos. Acá se fija el mensaje idéntico, que es la mitad verificable.
 * - PT-14 (CSRF): hoy no hay cookies de sesión, así que no hay nada que
 *   ejercitar. Vuelve a ser obligatoria si se implementa F-02b.
 */
describe('Matriz de autorización (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let jwt: JwtService;

  let adminToken: string;
  let tokenA: string;
  let empresaIdA: number;
  let csIdA: number;
  let csIdB: number;
  let diagnosticoIdB: number;

  const RUT_A = '77.111.222-6';
  const RUT_B = '77.444.555-2';
  const adminCorreo = 'admin-authz-smoke@ppthr.cl';
  const correoA = 'empresa-a-authz-smoke@ppthr.cl';
  const correoB = 'empresa-b-authz-smoke@ppthr.cl';

  async function crearInquilino(rut: string, nombre: string, correo: string) {
    const empresa = await request(app.getHttpServer())
      .post('/empresas')
      .send({
        razonSocial: nombre,
        aceptoPrivacidad: true,
        versionPolitica: VERSION_POLITICA_VIGENTE,
        rut,
        tamano: 'Pequeña',
        sector: 'Servicios',
        rubro: 'QA',
        nTrabajadores: 5,
        contacto: 'QA Bot',
        correo,
        region: 'Metropolitana',
      })
      .expect(201);
    const cuerpo = empresa.body as {
      id: number;
      diagnostico: { id: number };
    };

    const cs = await request(app.getHttpServer())
      .post('/clientes-suite')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ empresaId: cuerpo.id })
      .expect(201);

    return {
      empresaId: cuerpo.id,
      diagnosticoId: cuerpo.diagnostico.id,
      clienteSuiteId: (cs.body as { id: number }).id,
    };
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configurarApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);

    await borrarEmpresaPorRut(prisma, RUT_A);
    await borrarEmpresaPorRut(prisma, RUT_B);
    await prisma.usuario.deleteMany({
      where: { correo: { in: [adminCorreo, correoA, correoB] } },
    });

    adminToken = await crearUsuarioYLoguear(app, adminCorreo, 'ADMIN');

    const a = await crearInquilino(
      RUT_A,
      'Inquilino A SpA',
      'authz-a@smoketest.cl',
    );
    const b = await crearInquilino(
      RUT_B,
      'Inquilino B SpA',
      'authz-b@smoketest.cl',
    );
    empresaIdA = a.empresaId;
    csIdA = a.clienteSuiteId;
    csIdB = b.clienteSuiteId;
    diagnosticoIdB = b.diagnosticoId;

    tokenA = await crearUsuarioYLoguear(app, correoA, 'EMPRESA', csIdA);
    await crearUsuarioYLoguear(app, correoB, 'EMPRESA', csIdB);
  }, 60000);

  afterAll(async () => {
    await prisma.usuario.deleteMany({
      where: { correo: { in: [adminCorreo, correoA, correoB] } },
    });
    await borrarEmpresaPorRut(prisma, RUT_A);
    await borrarEmpresaPorRut(prisma, RUT_B);
    await app.close();
  });

  // ─── PT-01 · Sin autenticación, nada ────────────────────────────────────
  describe('PT-01 · rutas protegidas sin token', () => {
    const rutas: [string, string][] = [
      ['get', '/empresas'],
      ['get', '/reportes/resumen'],
      ['post', '/usuarios'],
      ['post', '/usuarios/invitar'],
      ['post', '/clientes-suite'],
      ['get', '/solicitudes/1'],
    ];

    it.each(rutas)('%s %s responde 401', async (metodo, ruta) => {
      const res = await request(app.getHttpServer())[metodo as 'get' | 'post'](
        ruta,
      );
      expect(res.status).toBe(401);
      // El cuerpo no debe explicar por qué falló (si el usuario existe, si el
      // token caducó, si el rol no alcanza): todo eso es información útil para
      // quien está probando.
      expect(JSON.stringify(res.body)).not.toMatch(
        /expired|caduc|no existe|rol|password|contraseña/i,
      );
    });
  });

  // ─── PT-02 · Aislamiento entre inquilinos (IDOR/BOLA) ────────────────────
  describe('PT-02 · el inquilino A no alcanza los datos de B', () => {
    it('GET /marco-estrategico/{B} → 403', async () => {
      await request(app.getHttpServer())
        .get(`/marco-estrategico/${csIdB}`)
        .set('Authorization', `Bearer ${tokenA}`)
        .expect(403);
    });

    it('PUT /marco-estrategico/{B} → 403 y no escribe nada', async () => {
      await request(app.getHttpServer())
        .put(`/marco-estrategico/${csIdB}`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ vision: 'escrito por el inquilino equivocado' })
        .expect(403);

      const marcoB = await prisma.marcoEstrategico.findUnique({
        where: { clienteSuiteId: csIdB },
      });
      expect(marcoB).toBeNull();
    });

    it('GET /clientes-suite/{B} → 403', async () => {
      await request(app.getHttpServer())
        .get(`/clientes-suite/${csIdB}`)
        .set('Authorization', `Bearer ${tokenA}`)
        .expect(403);
    });

    it('GET /informes/diagnostico/{diagnósticoDeB} → 403', async () => {
      await request(app.getHttpServer())
        .get(`/informes/diagnostico/${diagnosticoIdB}`)
        .set('Authorization', `Bearer ${tokenA}`)
        .expect(403);
    });

    it('rutas de solo ADMIN → 403 con un token EMPRESA', async () => {
      await request(app.getHttpServer())
        .get('/reportes/resumen')
        .set('Authorization', `Bearer ${tokenA}`)
        .expect(403);
      await request(app.getHttpServer())
        .get(`/empresas/${empresaIdA}`)
        .set('Authorization', `Bearer ${tokenA}`)
        .expect(403);
    });
  });

  // ─── PT-03 · Manipular el token sin volver a firmarlo ────────────────────
  it('PT-03 · un JWT con el payload alterado a ADMIN → 401', async () => {
    const [cabecera, payload, firma] = tokenA.split('.');
    const datos = JSON.parse(
      Buffer.from(payload, 'base64url').toString(),
    ) as Record<string, unknown>;
    datos.rol = 'ADMIN';
    datos.clienteSuiteId = csIdB;
    const payloadFalso = Buffer.from(JSON.stringify(datos)).toString(
      'base64url',
    );
    // Se conserva la firma original: es exactamente lo que puede hacer alguien
    // que tenga el token pero no el secreto.
    const falsificado = `${cabecera}.${payloadFalso}.${firma}`;

    await request(app.getHttpServer())
      .get('/reportes/resumen')
      .set('Authorization', `Bearer ${falsificado}`)
      .expect(401);
  });

  // ─── PT-04 · No se puede enumerar quién tiene cuenta ─────────────────────
  it('PT-04 · el login responde lo mismo con correo real y con inventado', async () => {
    const existente = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ correo: correoA, password: 'clave-incorrecta-1' })
      .expect(401);
    const inventado = await request(app.getHttpServer())
      .post('/auth/login')
      .send({
        correo: 'no-existe-authz@ppthr.cl',
        password: 'clave-incorrecta-1',
      })
      .expect(401);

    // Se descarta el timestamp, que obviamente difiere; lo que no puede
    // diferir es una sola letra del resto.
    const sinFecha = (cuerpo: unknown) => {
      const { timestamp, ...resto } = cuerpo as Record<string, unknown>;
      void timestamp;
      return resto;
    };
    expect(sinFecha(existente.body)).toEqual(sinFecha(inventado.body));

    // El filtro global anida el error original bajo `message`.
    const mensaje = (existente.body as { message: { message: string } }).message
      .message;
    expect(mensaje).toBe('Correo o contraseña incorrectos');
  });

  // ─── PT-06 · Validación de entrada ───────────────────────────────────────
  describe('PT-06 · entradas inválidas en POST /empresas', () => {
    const base = {
      razonSocial: 'Validación SpA',
      aceptoPrivacidad: true,
      versionPolitica: VERSION_POLITICA_VIGENTE,
      rut: '76.123.456-0',
      tamano: 'Pequeña',
      sector: 'Servicios',
      rubro: 'QA',
      nTrabajadores: 5,
      contacto: 'QA Bot',
      correo: 'validacion@smoketest.cl',
      region: 'Metropolitana',
    };

    // Un solo test para no gastar el límite de 5/min de la ruta pública: las
    // peticiones que devuelven 400 también cuentan para el throttler.
    it('rechaza el campo de más `rol` sin persistir nada (mass assignment)', async () => {
      const res = await request(app.getHttpServer())
        .post('/empresas')
        .send({ ...base, rol: 'ADMIN', id: 1 });

      expect(res.status).toBe(400);
      const creada = await prisma.empresa.findUnique({
        where: { rut: '761234560' },
      });
      expect(creada).toBeNull();
    });
  });

  // ─── PT-09 · Caducidad y revocación de sesión ────────────────────────────
  describe('PT-09 · sesiones inválidas', () => {
    it('(a) un JWT bien firmado pero caducado → 401', async () => {
      const [, payload] = tokenA.split('.');
      const datos = JSON.parse(
        Buffer.from(payload, 'base64url').toString(),
      ) as Record<string, unknown>;
      delete datos.exp;
      delete datos.iat;
      const caducado = jwt.sign(datos, { expiresIn: '-1h' });

      await request(app.getHttpServer())
        .get(`/clientes-suite/${csIdA}`)
        .set('Authorization', `Bearer ${caducado}`)
        .expect(401);
    });

    it('(b) cambiar la contraseña invalida los tokens ya emitidos (F-08)', async () => {
      const propio = await crearUsuarioYLoguear(
        app,
        'revocacion-authz-smoke@ppthr.cl',
        'EMPRESA',
        csIdA,
      );
      await request(app.getHttpServer())
        .get(`/clientes-suite/${csIdA}`)
        .set('Authorization', `Bearer ${propio}`)
        .expect(200);

      // Subir tokenVersion es lo que hace restablecer/activar por dentro.
      await prisma.usuario.update({
        where: { correo: 'revocacion-authz-smoke@ppthr.cl' },
        data: { tokenVersion: { increment: 1 } },
      });

      await request(app.getHttpServer())
        .get(`/clientes-suite/${csIdA}`)
        .set('Authorization', `Bearer ${propio}`)
        .expect(401);

      await prisma.usuario.deleteMany({
        where: { correo: 'revocacion-authz-smoke@ppthr.cl' },
      });
    });

    it('un usuario borrado no sigue entrando con su token (F-08)', async () => {
      const efimero = await crearUsuarioYLoguear(
        app,
        'efimero-authz-smoke@ppthr.cl',
        'EMPRESA',
        csIdA,
      );
      await prisma.usuario.deleteMany({
        where: { correo: 'efimero-authz-smoke@ppthr.cl' },
      });

      await request(app.getHttpServer())
        .get(`/clientes-suite/${csIdA}`)
        .set('Authorization', `Bearer ${efimero}`)
        .expect(401);
    });
  });

  // ─── PT-13 · Los informes de pago no se descargan sin activar ────────────
  it('PT-13 · un informe en estado GENERADO no se puede descargar', async () => {
    const informe = await prisma.informeGenerado.create({
      data: {
        diagnosticoId: (
          await prisma.diagnostico.findFirstOrThrow({
            where: { empresaId: empresaIdA },
          })
        ).id,
        tipo: 'HOJA_RUTA',
        contenidoJson: {},
        estado: 'GENERADO',
      },
    });

    await request(app.getHttpServer())
      .post(`/informes/${informe.id}/descargar`)
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(403);

    await prisma.informeGenerado.delete({ where: { id: informe.id } });
  });
});
