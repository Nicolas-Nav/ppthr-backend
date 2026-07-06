import { Module } from '@nestjs/common';
import { CorreosService } from './correos.service';

@Module({
  providers: [CorreosService],
  exports: [CorreosService],
})
export class CorreosModule {}
