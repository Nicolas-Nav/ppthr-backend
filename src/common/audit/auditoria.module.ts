import { Global, Module } from '@nestjs/common';
import { AuditoriaService } from './auditoria.service';
import { PrismaModule } from '../../prisma/prisma.module';

/**
 * `AuditoriaService` estaba declarado suelto en `AppModule`, así que solo lo
 * podía inyectar el interceptor global. Al registrar también los eventos de
 * sesión (H-09) hace falta desde `AuthService`, y de ahí en adelante desde
 * cualquier servicio que haga algo digno de dejar rastro.
 *
 * Va `@Global` para no tener que importarlo en cada módulo: es infraestructura
 * transversal, como Prisma, no una dependencia de dominio.
 */
@Global()
@Module({
  imports: [PrismaModule],
  providers: [AuditoriaService],
  exports: [AuditoriaService],
})
export class AuditoriaModule {}
