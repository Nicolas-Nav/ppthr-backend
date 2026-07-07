import { Module } from '@nestjs/common';
import { ClientesSuiteController } from './clientes-suite.controller';
import { ClientesSuiteService } from './clientes-suite.service';

@Module({
  controllers: [ClientesSuiteController],
  providers: [ClientesSuiteService],
  exports: [ClientesSuiteService],
})
export class ClientesSuiteModule {}
