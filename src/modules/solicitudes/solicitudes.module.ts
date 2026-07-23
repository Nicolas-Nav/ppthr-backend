import { Module } from '@nestjs/common';
import {
  SolicitudesController,
  SolicitudesPublicasController,
} from './solicitudes.controller';
import { SolicitudesService } from './solicitudes.service';
import { CorreosModule } from '../correos/correos.module';

@Module({
  imports: [CorreosModule],
  controllers: [SolicitudesController, SolicitudesPublicasController],
  providers: [SolicitudesService],
  exports: [SolicitudesService],
})
export class SolicitudesModule {}
