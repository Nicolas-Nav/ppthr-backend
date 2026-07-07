import { Module } from '@nestjs/common';
import { InformesController } from './informes.controller';
import { InformesService } from './informes.service';
import { ClaudeModule } from '../claude/claude.module';
import { EncuestasModule } from '../encuestas/encuestas.module';

@Module({
  imports: [ClaudeModule, EncuestasModule],
  controllers: [InformesController],
  providers: [InformesService],
})
export class InformesModule {}
