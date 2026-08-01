import { Controller, Get, Post, UseGuards } from '@nestjs/common';
import { ConfiguracionService } from './configuracion.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { Auditoria } from '../../common/decorators/auditoria.decorator';

@Controller('configuracion')
export class ConfiguracionController {
  constructor(private readonly configuracionService: ConfiguracionService) {}

  // Público: lo consumen la encuesta y resultados (páginas sin sesión), y
  // también el panel admin.
  @Get('utm')
  obtenerUtm() {
    return this.configuracionService.obtenerUtm();
  }

  @Post('utm/refrescar')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @Auditoria('ACTUALIZAR', 'configuracion')
  refrescarUtm() {
    return this.configuracionService.obtenerUtm(true);
  }
}
