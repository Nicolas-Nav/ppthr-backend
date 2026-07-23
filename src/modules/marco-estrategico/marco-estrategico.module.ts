import { Module } from '@nestjs/common';
import { MarcoEstrategicoController } from './marco-estrategico.controller';
import { MarcoEstrategicoService } from './marco-estrategico.service';

@Module({
  controllers: [MarcoEstrategicoController],
  providers: [MarcoEstrategicoService],
})
export class MarcoEstrategicoModule {}
