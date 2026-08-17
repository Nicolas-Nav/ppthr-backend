import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/common/configurar-app';

// La sonda que mira Cloud Run. Es pública y sin rate limit a propósito: si el
// sondeo compitiera con el tráfico real por la cuota, el monitoreo sería la
// causa de la caída.
describe('Health (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configurarApp(app);
    await app.init();
    // Escuchando de verdad ANTES de los tests. Si el servidor no escucha,
    // supertest lo levanta y lo cierra en CADA peticion: con Promise.all la
    // primera en terminar lo cerraba y mataba las otras en vuelo, que es el
    // `read ECONNRESET` que salia solo en CI (depende de milisegundos).
    await app.listen(0);
  }, 30000);

  afterAll(async () => {
    await app.close();
  });

  it('responde ok sin necesidad de sesión', async () => {
    const res = await request(app.getHttpServer()).get('/health').expect(200);
    expect((res.body as { estado: string }).estado).toBe('ok');
  });

  it('no se queda sin cuota: aguanta más peticiones que el límite global', async () => {
    // El tope global es 100/min por IP. Con @SkipThrottle, 120 seguidas pasan.
    //
    // Van en tandas de 20 en paralelo y no una por una: cada /health hace un
    // SELECT 1 contra la base remota, así que en serie son 120 idas y vueltas
    // de red y el test se pasaba de los 60 s por latencia, no por un fallo.
    // En tandas se mide lo que interesa —que el contador no se agote— sin
    // depender de lo lejos que esté la base.
    for (let tanda = 0; tanda < 6; tanda++) {
      await Promise.all(
        Array.from({ length: 20 }, () =>
          request(app.getHttpServer()).get('/health').expect(200),
        ),
      );
    }
  }, 120000);
});
