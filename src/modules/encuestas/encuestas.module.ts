import { Module } from '@nestjs/common';
import { EncuestasController } from './encuestas.controller';
import { EncuestasService } from './encuestas.service';
import { InformesModule } from '../informes/informes.module';
import { CorreosModule } from '../correos/correos.module';

@Module({
  imports: [InformesModule, CorreosModule],
  controllers: [EncuestasController],
  providers: [EncuestasService],
  exports: [EncuestasService],
})
export class EncuestasModule {}
