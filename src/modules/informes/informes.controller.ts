import {
  Controller,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { InformesService } from './informes.service';

@Controller('informes')
export class InformesController {
  constructor(private readonly informesService: InformesService) {}

  @Post('diagnostico/:diagnosticoId/:tipo')
  generar(
    @Param('diagnosticoId', ParseIntPipe) diagnosticoId: number,
    @Param('tipo') tipo: 'EJECUTIVO' | 'HOJA_RUTA' | 'GANTT',
  ) {
    return this.informesService.generar(diagnosticoId, tipo);
  }

  @Patch(':id/activar')
  activar(@Param('id', ParseIntPipe) id: number) {
    return this.informesService.activar(id);
  }

  @Post(':id/descargar')
  async descargar(@Param('id', ParseIntPipe) id: number, @Res() res: Response) {
    const archivo = await this.informesService.descargar(id);
    res.send(archivo);
  }
}
