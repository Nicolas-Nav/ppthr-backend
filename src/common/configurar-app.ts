import { INestApplication, ValidationPipe } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { HttpExceptionFilter } from './filters/http-exception.filter';

/**
 * Configuración que define **cómo responde** la API, compartida entre
 * `main.ts` y los e2e.
 *
 * Hasta ago-2026 los specs armaban la app solo con el ValidationPipe, sin el
 * filtro global. Es decir: los tests nunca probaron el manejo de errores real
 * de producción, y un test llegó a dar por bueno un 500 donde correspondía un
 * 404 (`solicitudes.e2e-spec`). Todo lo que cambie la respuesta va acá, para
 * que no vuelvan a separarse.
 *
 * Lo que es solo observabilidad (LoggingInterceptor) se queda en `main.ts`: no
 * cambia ninguna respuesta y en los tests sería puro ruido.
 */
export function configurarApp(app: INestApplication): void {
  // Sin esto `req.cookies` es undefined y la sesión por cookie (F-02b) no
  // existe. Va acá y no en main.ts justamente para que los e2e ejerciten el
  // mismo camino que producción.
  app.use(cookieParser());

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      // Una propiedad no declarada ahora devuelve 400 en vez de descartarse en
      // silencio: si el frontend manda algo que el DTO no espera, se ve.
      forbidNonWhitelisted: true,
    }),
  );
  app.useGlobalFilters(new HttpExceptionFilter());
}
