import { Module } from '@nestjs/common';
import { MarcoEstrategicoController } from './marco-estrategico.controller';
import { MarcoEstrategicoService } from './marco-estrategico.service';
import { ClaudeModule } from '../claude/claude.module';

@Module({
  imports: [ClaudeModule],
  controllers: [MarcoEstrategicoController],
  providers: [MarcoEstrategicoService],
})
export class MarcoEstrategicoModule {}
