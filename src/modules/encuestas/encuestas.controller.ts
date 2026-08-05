import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  StreamableFile,
} from '@nestjs/common';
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

  // Estado liviano (sin renderizar el PDF) para que el frontend haga polling
  // mientras el Informe Ejecutivo se genera en segundo plano tras finalizar
  // (ver EncuestasService.generarInformeYAvisar). Puede pollearse seguido.
  @SkipThrottle()
  @Get(':token/informe-ejecutivo/estado')
  estadoInformeEjecutivo(@Param('token') token: string) {
    return this.encuestasService.estadoEjecutivo(token);
  }

  // Descarga pública del Informe Ejecutivo (PDF), autorizada por el token (la
  // usa el botón en la página de Resultados). El Ejecutivo es gratuito.
  @Get(':token/informe-ejecutivo')
  async descargarEjecutivo(
    @Param('token') token: string,
  ): Promise<StreamableFile> {
    const archivo =
      await this.encuestasService.descargarEjecutivoPublico(token);
    return new StreamableFile(archivo.buffer, {
      type: archivo.contentType,
      disposition: `attachment; filename="${archivo.filename}"`,
    });
  }
}
