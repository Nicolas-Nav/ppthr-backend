import { Module } from '@nestjs/common';
import { EncuestasController } from './encuestas.controller';
import { EncuestasService } from './encuestas.service';
import { InformesModule } from '../informes/informes.module';
import { CorreosModule } from '../correos/correos.module';
import { PreguntasModule } from '../preguntas/preguntas.module';

@Module({
  imports: [InformesModule, CorreosModule, PreguntasModule],
  controllers: [EncuestasController],
  providers: [EncuestasService],
  exports: [EncuestasService],
})
export class EncuestasModule {}
