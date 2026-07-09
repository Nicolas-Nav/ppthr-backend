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
import { MarcoEstrategicoService } from './marco-estrategico.service';
import { ActualizarMarcoEstrategicoDto } from './dto/actualizar-marco-estrategico.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';

@Controller('marco-estrategico')
@UseGuards(JwtAuthGuard)
export class MarcoEstrategicoController {
  constructor(
    private readonly marcoEstrategicoService: MarcoEstrategicoService,
  ) {}

  @Get(':clienteSuiteId')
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
  actualizar(
    @Param('clienteSuiteId', ParseIntPipe) clienteSuiteId: number,
    @Body() dto: ActualizarMarcoEstrategicoDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.marcoEstrategicoService.actualizar(clienteSuiteId, dto, user);
  }

  @Post('revisar-ia')
  revisarConIA(@Body() dto: Record<string, unknown>) {
    return this.marcoEstrategicoService.revisarConIA(dto);
  }
}
