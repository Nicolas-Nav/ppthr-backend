import { Module } from '@nestjs/common';
import { InformesController } from './informes.controller';
import { InformesService } from './informes.service';
import { ClaudeModule } from '../claude/claude.module';
import { ConfiguracionModule } from '../configuracion/configuracion.module';
import { CorreosModule } from '../correos/correos.module';

@Module({
  imports: [ClaudeModule, ConfiguracionModule, CorreosModule],
  controllers: [InformesController],
  providers: [InformesService],
  exports: [InformesService],
})
export class InformesModule {}
