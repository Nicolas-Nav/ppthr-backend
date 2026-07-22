import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { Throttle } from '@nestjs/throttler';
import { MarcoEstrategicoService } from './marco-estrategico.service';
import { ActualizarMarcoEstrategicoDto } from './dto/actualizar-marco-estrategico.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { Auditoria } from '../../common/decorators/auditoria.decorator';

@Controller('marco-estrategico')
export class MarcoEstrategicoController {
  constructor(
    private readonly marcoEstrategicoService: MarcoEstrategicoService,
  ) {}

  // ── Página libre (sin login), por token de navegador ──────────────────────
  @Get('libre/:token')
  @Auditoria('LEER', 'marco_libre')
  obtenerLibre(@Param('token') token: string) {
    return this.marcoEstrategicoService.obtenerLibre(token);
  }

  @Put('libre/:token')
  @Auditoria('ACTUALIZAR', 'marco_libre')
  guardarLibre(
    @Param('token') token: string,
    @Body() dto: Record<string, unknown>,
  ) {
    return this.marcoEstrategicoService.guardarLibre(
      token,
      dto as Prisma.InputJsonValue,
    );
  }

  // Revisión de coherencia con IA — pública (recibe el borrador, no lee la BD).
  // Límite estricto: cada llamada consume API de IA (costo). 5 por minuto por IP.
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  @Post('revisar-ia')
  revisarConIA(@Body() dto: Record<string, unknown>) {
    return this.marcoEstrategicoService.revisarConIA(dto);
  }

  // ── Por ClienteSuite (con login) ──────────────────────────────────────────
  @Get(':clienteSuiteId')
  @UseGuards(JwtAuthGuard)
  @Auditoria('LEER', 'marco_estrategico')
  obtener(
    @Param('clienteSuiteId', ParseIntPipe) clienteSuiteId: number,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.marcoEstrategicoService.obtenerPorClienteSuite(
      clienteSuiteId,
      user,
    );
  }

  @Put(':clienteSuiteId')
  @UseGuards(JwtAuthGuard)
  @Auditoria('ACTUALIZAR', 'marco_estrategico')
  actualizar(
    @Param('clienteSuiteId', ParseIntPipe) clienteSuiteId: number,
    @Body() dto: ActualizarMarcoEstrategicoDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.marcoEstrategicoService.actualizar(clienteSuiteId, dto, user);
  }
}
