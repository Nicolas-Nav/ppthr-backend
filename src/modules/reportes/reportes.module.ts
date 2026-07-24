import { Module } from '@nestjs/common';
import { ReportesController } from './reportes.controller';
import { ReportesService } from './reportes.service';
import { PreguntasModule } from '../preguntas/preguntas.module';

@Module({
  imports: [PreguntasModule],
  controllers: [ReportesController],
  providers: [ReportesService],
})
export class ReportesModule {}
