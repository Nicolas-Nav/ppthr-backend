import {
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { InformesService } from './informes.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';

@Controller('informes')
@UseGuards(JwtAuthGuard)
export class InformesController {
  constructor(private readonly informesService: InformesService) {}

  @Post('diagnostico/:diagnosticoId/:tipo')
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  generar(
    @Param('diagnosticoId', ParseIntPipe) diagnosticoId: number,
    @Param('tipo') tipo: 'EJECUTIVO' | 'HOJA_RUTA' | 'GANTT',
  ) {
    return this.informesService.generar(diagnosticoId, tipo);
  }

  @Get('diagnostico/:diagnosticoId')
  listarPorDiagnostico(
    @Param('diagnosticoId', ParseIntPipe) diagnosticoId: number,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.informesService.listarPorDiagnostico(diagnosticoId, user);
  }

  @Patch(':id/activar')
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  activar(@Param('id', ParseIntPipe) id: number) {
    return this.informesService.activar(id);
  }

  @Post(':id/descargar')
  async descargar(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: JwtPayload,
    @Res() res: Response,
  ) {
    const { buffer, filename, contentType } =
      await this.informesService.descargar(id, user);
    res
      .status(200)
      .set({
        'Content-Type': contentType,
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Content-Length': buffer.length,
      })
      .send(buffer);
  }
}
