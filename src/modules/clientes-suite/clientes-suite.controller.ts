import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ClientesSuiteService } from './clientes-suite.service';
import { CrearClienteSuiteDto } from './dto/crear-cliente-suite.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';

@Controller('clientes-suite')
@UseGuards(JwtAuthGuard)
export class ClientesSuiteController {
  constructor(private readonly clientesSuiteService: ClientesSuiteService) {}

  @Post()
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  crear(@Body() dto: CrearClienteSuiteDto) {
    return this.clientesSuiteService.crear(dto);
  }

  @Get(':id')
  obtener(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.clientesSuiteService.findOne(id, user);
  }

  @Get('empresa/:empresaId')
  obtenerPorEmpresa(
    @Param('empresaId', ParseIntPipe) empresaId: number,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.clientesSuiteService.findByEmpresa(empresaId, user);
  }
}
