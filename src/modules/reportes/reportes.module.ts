import { Module } from '@nestjs/common';
import { ReportesController } from './reportes.controller';
import { ReportesService } from './reportes.service';
import { PreguntasModule } from '../preguntas/preguntas.module';
import { ConfiguracionModule } from '../configuracion/configuracion.module';

@Module({
  imports: [PreguntasModule, ConfiguracionModule],
  controllers: [ReportesController],
  providers: [ReportesService],
})
export class ReportesModule {}
