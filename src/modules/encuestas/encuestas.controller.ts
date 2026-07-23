import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { EncuestasService } from './encuestas.service';
import { GuardarRespuestaDto } from './dto/guardar-respuesta.dto';

@Controller('encuestas')
export class EncuestasController {
  constructor(private readonly encuestasService: EncuestasService) {}

  @Post('iniciar')
  iniciar(@Query('empresaId') empresaId: number) {
    return this.encuestasService.iniciar(Number(empresaId));
  }

  // Responder el diagnóstico son muchas peticiones (una por pregunta, ~194) en
  // poco tiempo: se exime del límite global (va protegido por el token). Sin
  // esto, una encuesta larga se cortaría a mitad con 429.
  @SkipThrottle()
  @Get(':token')
  obtenerDiagnostico(@Param('token') token: string) {
    return this.encuestasService.obtenerDiagnostico(token);
  }

  @SkipThrottle()
  @Post(':token/respuestas')
  guardarRespuesta(
    @Param('token') token: string,
    @Body() dto: GuardarRespuestaDto,
  ) {
    return this.encuestasService.guardarRespuesta(token, dto);
  }

  @SkipThrottle()
  @Get(':token/progreso')
  progreso(@Param('token') token: string) {
    return this.encuestasService.obtenerProgreso(token);
  }

  @Post(':token/finalizar')
  finalizar(@Param('token') token: string) {
    return this.encuestasService.finalizar(token);
  }
}
