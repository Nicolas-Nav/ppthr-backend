import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import type { Request, Response, NextFunction } from 'express';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor';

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
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  app.useGlobalFilters(new HttpExceptionFilter());
  app.useGlobalInterceptors(new LoggingInterceptor());

  await app.listen(configService.get<number>('app.port') ?? 3001);
}
void bootstrap();
