import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Put,
  UseGuards,
} from '@nestjs/common';
import { MarcoEstrategicoService } from './marco-estrategico.service';
import { ActualizarMarcoEstrategicoDto } from './dto/actualizar-marco-estrategico.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { Auditoria } from '../../common/decorators/auditoria.decorator';

// El Marco Estratégico es solo para un Cliente Suite con sesión iniciada:
// todos los endpoints exigen login. (Se retiró el modo libre por token.)
@Controller('marco-estrategico')
@UseGuards(JwtAuthGuard)
export class MarcoEstrategicoController {
  constructor(
    private readonly marcoEstrategicoService: MarcoEstrategicoService,
  ) {}

  @Get(':clienteSuiteId')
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
  @Auditoria('ACTUALIZAR', 'marco_estrategico')
  actualizar(
    @Param('clienteSuiteId', ParseIntPipe) clienteSuiteId: number,
    @Body() dto: ActualizarMarcoEstrategicoDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.marcoEstrategicoService.actualizar(clienteSuiteId, dto, user);
  }
}
