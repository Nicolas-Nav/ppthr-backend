import { Module } from '@nestjs/common';
import {
  UsuariosController,
  ActivacionController,
} from './usuarios.controller';
import { UsuariosService } from './usuarios.service';
import { CorreosModule } from '../correos/correos.module';

@Module({
  imports: [CorreosModule],
  controllers: [UsuariosController, ActivacionController],
  providers: [UsuariosService],
  exports: [UsuariosService],
})
export class UsuariosModule {}
