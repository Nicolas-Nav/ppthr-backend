import { Module } from '@nestjs/common';
import { RetencionService } from './retencion.service';
import { CorreosModule } from '../correos/correos.module';
import { AuditoriaService } from '../../common/audit/auditoria.service';

@Module({
  imports: [CorreosModule],
  providers: [RetencionService, AuditoriaService],
})
export class RetencionModule {}
