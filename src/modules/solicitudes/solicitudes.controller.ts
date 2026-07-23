import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { SolicitudesService } from './solicitudes.service';
import { CrearSolicitudDto } from './dto/crear-solicitud.dto';
import { CrearSolicitudPublicaDto } from './dto/crear-solicitud-publica.dto';
import { ActualizarEstadoSolicitudDto } from './dto/actualizar-estado-solicitud.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';

// Endpoint público (sin login): el cliente solicita un plan desde sus
// resultados. Va en un controller aparte para no heredar los guards de admin.
@Controller('solicitudes')
export class SolicitudesPublicasController {
  constructor(private readonly solicitudesService: SolicitudesService) {}

  // Límite contra spam: 5 solicitudes por minuto por IP.
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  @Post('publica')
  crearPublica(@Body() dto: CrearSolicitudPublicaDto) {
    return this.solicitudesService.crearPublica(dto);
  }
}

@Controller('solicitudes')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class SolicitudesController {
  constructor(private readonly solicitudesService: SolicitudesService) {}

  @Post()
  crear(@Body() dto: CrearSolicitudDto) {
    return this.solicitudesService.crear(dto);
  }

  @Patch(':id/estado')
  actualizarEstado(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarEstadoSolicitudDto,
  ) {
    return this.solicitudesService.actualizarEstado(id, dto);
  }

  @Get(':id')
  obtener(@Param('id', ParseIntPipe) id: number) {
    return this.solicitudesService.findOne(id);
  }

  @Get('empresa/:empresaId')
  obtenerPorEmpresa(@Param('empresaId', ParseIntPipe) empresaId: number) {
    return this.solicitudesService.findByEmpresa(empresaId);
  }
}
