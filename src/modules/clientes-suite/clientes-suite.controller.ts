import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
} from '@nestjs/common';
import { ClientesSuiteService } from './clientes-suite.service';
import { CrearClienteSuiteDto } from './dto/crear-cliente-suite.dto';

@Controller('clientes-suite')
export class ClientesSuiteController {
  constructor(private readonly clientesSuiteService: ClientesSuiteService) {}

  @Post()
  crear(@Body() dto: CrearClienteSuiteDto) {
    return this.clientesSuiteService.crear(dto);
  }

  @Get(':id')
  obtener(@Param('id', ParseIntPipe) id: number) {
    return this.clientesSuiteService.findOne(id);
  }

  @Get('empresa/:empresaId')
  obtenerPorEmpresa(@Param('empresaId', ParseIntPipe) empresaId: number) {
    return this.clientesSuiteService.findByEmpresa(empresaId);
  }
}
