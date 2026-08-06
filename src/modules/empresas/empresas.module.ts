import { Module } from '@nestjs/common';
import { EmpresasController } from './empresas.controller';
import { EmpresasService } from './empresas.service';
import { CorreosModule } from '../correos/correos.module';
import { CatalogosModule } from '../catalogos/catalogos.module';
import { EncuestasModule } from '../encuestas/encuestas.module';

@Module({
  imports: [CorreosModule, CatalogosModule, EncuestasModule],
  controllers: [EmpresasController],
  providers: [EmpresasService],
  exports: [EmpresasService],
})
export class EmpresasModule {}
