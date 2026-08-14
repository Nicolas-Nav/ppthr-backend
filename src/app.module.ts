import { Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { ScheduleModule } from '@nestjs/schedule';
import { PrismaModule } from './prisma/prisma.module';
import { AuditoriaService } from './common/audit/auditoria.service';
import { HealthController } from './common/health.controller';
import { AuditoriaInterceptor } from './common/interceptors/auditoria.interceptor';
import { EmpresasModule } from './modules/empresas/empresas.module';
import { EncuestasModule } from './modules/encuestas/encuestas.module';
import { PreguntasModule } from './modules/preguntas/preguntas.module';
import { InformesModule } from './modules/informes/informes.module';
import { ClaudeModule } from './modules/claude/claude.module';
import { AuthModule } from './modules/auth/auth.module';
import { UsuariosModule } from './modules/usuarios/usuarios.module';
import { CorreosModule } from './modules/correos/correos.module';
import { MarcoEstrategicoModule } from './modules/marco-estrategico/marco-estrategico.module';
import { ClientesSuiteModule } from './modules/clientes-suite/clientes-suite.module';
import { SolicitudesModule } from './modules/solicitudes/solicitudes.module';
import { ReportesModule } from './modules/reportes/reportes.module';
import { EventosModule } from './modules/eventos/eventos.module';
import { CatalogosModule } from './modules/catalogos/catalogos.module';
import { ConfiguracionModule } from './modules/configuracion/configuracion.module';
import { RetencionModule } from './modules/retencion/retencion.module';
import { CsrfGuard } from './modules/auth/csrf.guard';
import appConfig from './config/app.config';
import databaseConfig from './config/database.config';
import { validarEntorno } from './config/env.validation';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [appConfig, databaseConfig],
      // Si falta algo crítico, el proceso muere acá con un mensaje que dice
      // qué variable es, en vez de arrancar y fallar en la primera petición.
      validate: validarEntorno,
    }),
    // Rate limiting global: 100 req/min por IP (holgado para la encuesta, que
    // hace muchos POST de respuestas). Los endpoints sensibles (login, IA) llevan
    // un @Throttle más estricto. Usa req.ip, que respeta el trust proxy de main.ts.
    ThrottlerModule.forRoot([{ ttl: 60000, limit: 100 }]),
    ScheduleModule.forRoot(),
    PrismaModule,
    EmpresasModule,
    EncuestasModule,
    PreguntasModule,
    InformesModule,
    ClaudeModule,
    AuthModule,
    UsuariosModule,
    CorreosModule,
    MarcoEstrategicoModule,
    ClientesSuiteModule,
    SolicitudesModule,
    ReportesModule,
    EventosModule,
    CatalogosModule,
    ConfiguracionModule,
    RetencionModule,
  ],
  controllers: [HealthController],
  providers: [
    AuditoriaService,
    { provide: APP_INTERCEPTOR, useClass: AuditoriaInterceptor },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    // Global: cubre TODAS las rutas de escritura sin tener que acordarse de
    // ponerlo en cada controller. Las que no usan cookie salen solas (ver
    // CsrfGuard: sin cookie de CSRF no hay nada que proteger).
    { provide: APP_GUARD, useClass: CsrfGuard },
  ],
})
export class AppModule {}
