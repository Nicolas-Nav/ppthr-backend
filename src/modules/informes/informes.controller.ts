import {
  Controller,
  Get,
  Param,
  ParseEnumPipe,
  ParseIntPipe,
  Patch,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import { TipoInforme } from '@prisma/client';
import type { Response } from 'express';
import { InformesService } from './informes.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { Auditoria } from '../../common/decorators/auditoria.decorator';

@Controller('informes')
@UseGuards(JwtAuthGuard)
export class InformesController {
  constructor(private readonly informesService: InformesService) {}

  @Post('diagnostico/:diagnosticoId/:tipo')
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  @Auditoria('CREAR', 'informes_generados')
  generar(
    @Param('diagnosticoId', ParseIntPipe) diagnosticoId: number,
    // ParseEnumPipe y no solo el tipo de TS: la unión desaparece en runtime,
    // así que un tipo inventado llegaba hasta Claude (llamada real, ~1 min y
    // coste) para recién fallar en Prisma (F-15).
    @Param('tipo', new ParseEnumPipe(TipoInforme)) tipo: TipoInforme,
  ) {
    return this.informesService.generar(diagnosticoId, tipo);
  }

  @Get('diagnostico/:diagnosticoId')
  @Auditoria('LEER', 'informes_generados')
  listarPorDiagnostico(
    @Param('diagnosticoId', ParseIntPipe) diagnosticoId: number,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.informesService.listarPorDiagnostico(diagnosticoId, user);
  }

  // Auto-servicio del cliente: genera (si falta) su propio Informe Ejecutivo.
  // Prefijo 'ejecutivo/' distinto para no chocar con la ruta genérica de admin
  // 'diagnostico/:diagnosticoId/:tipo'.
  @Post('ejecutivo/:diagnosticoId')
  @Auditoria('CREAR', 'informes_generados')
  generarEjecutivoCliente(
    @Param('diagnosticoId', ParseIntPipe) diagnosticoId: number,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.informesService.generarEjecutivoCliente(diagnosticoId, user);
  }

  @Patch(':id/activar')
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  @Auditoria('ACTUALIZAR', 'informes_generados')
  activar(@Param('id', ParseIntPipe) id: number) {
    return this.informesService.activar(id);
  }

  @Post(':id/descargar')
  @Auditoria('EXPORTAR', 'informes_generados')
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
