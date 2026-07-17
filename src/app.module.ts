import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from './prisma/prisma.module';
import { AuditoriaService } from './common/audit/auditoria.service';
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
import appConfig from './config/app.config';
import databaseConfig from './config/database.config';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, load: [appConfig, databaseConfig] }),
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
  ],
  providers: [
    AuditoriaService,
    { provide: APP_INTERCEPTOR, useClass: AuditoriaInterceptor },
  ],
})
export class AppModule {}
