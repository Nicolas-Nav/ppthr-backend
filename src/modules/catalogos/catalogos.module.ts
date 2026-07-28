import { Module } from '@nestjs/common';
import { CatalogosService } from './catalogos.service';

@Module({
  providers: [CatalogosService],
  exports: [CatalogosService],
})
export class CatalogosModule {}
