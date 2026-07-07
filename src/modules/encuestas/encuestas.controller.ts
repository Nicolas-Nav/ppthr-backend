import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { EncuestasService } from './encuestas.service';
import { GuardarRespuestaDto } from './dto/guardar-respuesta.dto';

@Controller('encuestas')
export class EncuestasController {
  constructor(private readonly encuestasService: EncuestasService) {}

  @Post('iniciar')
  iniciar(@Query('empresaId') empresaId: number) {
    return this.encuestasService.iniciar(Number(empresaId));
  }

  @Get(':token')
  obtenerDiagnostico(@Param('token') token: string) {
    return this.encuestasService.obtenerDiagnostico(token);
  }

  @Post(':token/respuestas')
  guardarRespuesta(
    @Param('token') token: string,
    @Body() dto: GuardarRespuestaDto,
  ) {
    return this.encuestasService.guardarRespuesta(token, dto);
  }

  @Get(':token/progreso')
  progreso(@Param('token') token: string) {
    return this.encuestasService.obtenerProgreso(token);
  }

  @Post(':token/finalizar')
  finalizar(@Param('token') token: string) {
    return this.encuestasService.finalizar(token);
  }
}
