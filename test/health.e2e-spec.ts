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
    for (let i = 0; i < 120; i++) {
      await request(app.getHttpServer()).get('/health').expect(200);
    }
  }, 60000);
});
