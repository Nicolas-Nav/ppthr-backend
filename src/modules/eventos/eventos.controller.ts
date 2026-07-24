import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { EventosService } from './eventos.service';
import { RegistrarEventoDto } from './dto/registrar-evento.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';

@Controller('eventos')
@UseGuards(JwtAuthGuard)
export class EventosController {
  constructor(private readonly eventosService: EventosService) {}

  @Post()
  registrar(@Body() dto: RegistrarEventoDto, @CurrentUser() user: JwtPayload) {
    return this.eventosService.registrar(dto.modulo, user.clienteSuiteId);
  }
}
