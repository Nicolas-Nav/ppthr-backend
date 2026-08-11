import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import type { Request, Response, NextFunction } from 'express';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { configurarApp } from './common/configurar-app';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor';

const logger = new Logger('Proceso');

/**
 * Errores que escapan a todo lo demás.
 *
 * Node 22 **termina el proceso** ante una promesa rechazada sin `catch` (es el
 * comportamiento por defecto desde Node 15). En Cloud Run eso significa que la
 * instancia muere y todas las peticiones en vuelo se cortan con 503, sin dejar
 * rastro de por qué. Como el trabajo en segundo plano de esta app (generar el
 * informe, mandar correos) vive de promesas, un solo descuido tumbaba el
 * servicio: se registra y se sigue.
 *
 * `uncaughtException` es distinto: el proceso queda en un estado indefinido y
 * seguir sirviendo desde ahí es peor que reiniciar. Se cierra ordenadamente
 * para que Cloud Run levante una instancia limpia.
 */
function registrarErroresDeProceso(app: NestExpressApplication) {
  process.on('unhandledRejection', (razon) => {
    logger.error(
      `Promesa rechazada sin manejar: ${razon instanceof Error ? razon.message : String(razon)}`,
      razon instanceof Error ? razon.stack : undefined,
    );
  });

  process.on('uncaughtException', (error) => {
    logger.error(`Excepción no capturada: ${error.message}`, error.stack);
    // Si el cierre ordenado se cuelga, salir igual: quedarse a medias es la
    // peor opción de las tres.
    const corte = setTimeout(() => process.exit(1), 10_000);
    corte.unref();
    void app.close().finally(() => process.exit(1));
  });
}

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const configService = app.get(ConfigService);

  // Detrás de un proxy (ngrok / balanceador), confiar en x-forwarded-* para
  // saber el protocolo real y decidir el redirect a HTTPS.
  app.set('trust proxy', 1);
  app.use(
    helmet({
      hsts: { maxAge: 15552000, includeSubDomains: true },
    }),
  );
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (
      configService.get<string>('NODE_ENV') === 'production' &&
      req.headers['x-forwarded-proto'] !== 'https'
    ) {
      return res.redirect(301, `https://${req.headers.host}${req.url}`);
    }
    next();
  });

  app.enableCors({ origin: configService.get<string[]>('app.corsOrigin') });
  configurarApp(app);
  app.useGlobalInterceptors(new LoggingInterceptor());

  // Sin esto, el SIGTERM de Cloud Run mata el proceso de golpe en cada
  // despliegue: las peticiones en curso se cortan y Prisma nunca cierra sus
  // conexiones. Con los hooks, Nest drena primero y recién ahí sale.
  app.enableShutdownHooks();
  registrarErroresDeProceso(app);

  await app.listen(configService.get<number>('app.port') ?? 3001);
}
void bootstrap();
