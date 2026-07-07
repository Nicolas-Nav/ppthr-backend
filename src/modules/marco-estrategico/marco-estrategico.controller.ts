import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
} from '@nestjs/common';
import { MarcoEstrategicoService } from './marco-estrategico.service';
import { ActualizarMarcoEstrategicoDto } from './dto/actualizar-marco-estrategico.dto';

@Controller('marco-estrategico')
export class MarcoEstrategicoController {
  constructor(
    private readonly marcoEstrategicoService: MarcoEstrategicoService,
  ) {}

  @Get(':clienteSuiteId')
  obtener(@Param('clienteSuiteId', ParseIntPipe) clienteSuiteId: number) {
    return this.marcoEstrategicoService.obtenerPorClienteSuite(clienteSuiteId);
  }

  @Put(':clienteSuiteId')
  actualizar(
    @Param('clienteSuiteId', ParseIntPipe) clienteSuiteId: number,
    @Body() dto: ActualizarMarcoEstrategicoDto,
  ) {
    return this.marcoEstrategicoService.actualizar(clienteSuiteId, dto);
  }

  @Post('revisar-ia')
  revisarConIA(@Body() dto: Record<string, unknown>) {
    return this.marcoEstrategicoService.revisarConIA(dto);
  }
}
