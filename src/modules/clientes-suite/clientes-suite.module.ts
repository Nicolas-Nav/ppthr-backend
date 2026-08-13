import { Module } from '@nestjs/common';
import { UsuariosModule } from '../usuarios/usuarios.module';
import { ClientesSuiteController } from './clientes-suite.controller';
import { ClientesSuiteService } from './clientes-suite.service';

@Module({
  // Convertir en ClienteSuite manda la invitación de cuenta en el mismo paso.
  // No hay ciclo: UsuariosModule no depende de este.
  imports: [UsuariosModule],
  controllers: [ClientesSuiteController],
  providers: [ClientesSuiteService],
  exports: [ClientesSuiteService],
})
export class ClientesSuiteModule {}
