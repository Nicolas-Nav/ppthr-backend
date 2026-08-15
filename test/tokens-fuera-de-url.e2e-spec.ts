import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import type { HttpAdapterHost } from '@nestjs/core';
import { HttpAdapterHost as HttpAdapterHostToken } from '@nestjs/core';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/common/configurar-app';
import { urlSegura } from '../src/common/log-url';

/**
 * PT-11 · Ningún token de un solo uso puede volver a la URL (H-01).
 *
 * El fallo original no fue que alguien escribiera mal una ruta: fue que
 * **parecía natural** poner el token en el path, y nadie reparó en que Cloud
 * Run registra la URL completa de cada petición. Un test que revise una ruta
 * concreta no evita que mañana se añada otra igual.
 *
 * Por eso este mira TODAS las rutas registradas y falla si alguna declara un
 * parámetro que huela a credencial. Es la única forma de que el arreglo
 * sobreviva a quien no leyó el informe.
 */
describe('PT-11 · tokens fuera de la URL (e2e)', () => {
  let app: INestApplication<App>;

  /** Nombres de parámetro que no pueden aparecer nunca en un path. */
  const PROHIBIDOS = /:(token|codigo|secreto|password|clave)\b/i;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    configurarApp(app);
    await app.init();
  }, 30000);

  afterAll(async () => {
    await app.close();
  });

  it('ninguna ruta registrada lleva un token en el path', () => {
    const adapter = app.get<HttpAdapterHost>(HttpAdapterHostToken);
    // `router` en Express 5, `_router` en 4: se prueban los dos para que el
    // test no se vuelva silenciosamente inútil al subir de versión.
    type Capa = { route?: { path?: string } };
    const servidor = adapter.httpAdapter.getInstance<{
      router?: { stack?: Capa[] };
      _router?: { stack?: Capa[] };
    }>();
    const pila: Capa[] =
      servidor.router?.stack ?? servidor._router?.stack ?? [];

    const rutas = pila
      .map((capa) => capa.route?.path)
      .filter((p): p is string => typeof p === 'string');

    // Si esto falla, es que no se pudieron leer las rutas: mejor saberlo que
    // dar por bueno un test que en realidad no comprueba nada.
    expect(rutas.length).toBeGreaterThan(10);

    const conToken = rutas.filter((r) => PROHIBIDOS.test(r));
    expect(conToken).toEqual([]);
  });

  it('el redactor de logs tapa un token aunque aparezca en una ruta nueva', () => {
    // Red de seguridad por si alguien vuelve a meter uno: la redacción es por
    // FORMA del valor, así que no depende de que la ruta esté prevista.
    const uuid = '8a12ff2c-26f6-4f54-a282-116384839c7f';
    const hex = 'a'.repeat(64);

    expect(urlSegura(`/ruta/nueva/${uuid}`)).not.toContain(uuid);
    expect(urlSegura(`/otra?t=${hex}`)).not.toContain(hex);
    // Y no estropea los nombres de ruta, que es lo que hacía la versión
    // anterior: escribía "/encuestas/[REDACTADO]/progreso" y el log dejaba de
    // decir qué se había llamado.
    expect(urlSegura('/encuestas/diagnostico/progreso')).toBe(
      '/encuestas/diagnostico/progreso',
    );
  });
});
