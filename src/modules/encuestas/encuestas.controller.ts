import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Auditoria } from '../../common/decorators/auditoria.decorator';
import { EncuestasService } from './encuestas.service';
import { GuardarRespuestaDto } from './dto/guardar-respuesta.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';

@Controller('encuestas')
export class EncuestasController {
  constructor(private readonly encuestasService: EncuestasService) {}

  // Diagnóstico nuevo para la empresa del cliente con sesión (lo usa "Mi
  // diagnóstico" en la Suite). Antes esta ruta era pública y recibía
  // ?empresaId=N, así que cualquiera podía crear diagnósticos a nombre de
  // empresas ajenas y dispararles el correo con el link de continuación.
  // Ahora la empresa se deduce del JWT y no viaja como parámetro.
  @UseGuards(JwtAuthGuard)
  @Post('iniciar')
  iniciar(@CurrentUser() user: JwtPayload) {
    return this.encuestasService.iniciarParaSesion(user);
  }

  // Rehacer el diagnóstico: público como el resto de las rutas :token, pero
  // autorizado por el token de un diagnóstico anterior de la misma empresa.
  //
  // 3 por hora y no el global de 100/min: cada llamada crea una fila Y manda un
  // correo al titular. Con el límite global, quien tuviera el token —que no
  // caduca— podía generarle 100 diagnósticos y 100 correos por minuto a la
  // empresa: acoso dirigido y riesgo de que el remitente pierda reputación.
  // El mismo patrón ya se había evitado en EmpresasService.repetirDiagnostico;
  // esta ruta lo reintroducía por otro camino (H-04).
  @Throttle({ default: { ttl: 3_600_000, limit: 3 } })
  @Auditoria('CREAR', 'diagnosticos')
  @Post(':token/rehacer')
  rehacer(@Param('token') token: string) {
    return this.encuestasService.rehacer(token);
  }

  // Responder el diagnóstico son muchas peticiones (una por pregunta, ~194) en
  // poco tiempo: se exime del límite global (va protegido por el token). Sin
  // esto, una encuesta larga se cortaría a mitad con 429.
  // Holgado pero acotado: sin límite, esta ruta y /progreso eran DoS gratis
  // (F-05). Una encuesta real hace ~194 POST seguidos, de ahí los 300.
  @Throttle({ default: { ttl: 60_000, limit: 60 } })
  @Auditoria('LEER', 'diagnosticos')
  @Get(':token')
  obtenerDiagnostico(@Param('token') token: string) {
    return this.encuestasService.obtenerDiagnostico(token);
  }

  @Throttle({ default: { ttl: 60_000, limit: 300 } })
  @Post(':token/respuestas')
  guardarRespuesta(
    @Param('token') token: string,
    @Body() dto: GuardarRespuestaDto,
  ) {
    return this.encuestasService.guardarRespuesta(token, dto);
  }

  @Throttle({ default: { ttl: 60_000, limit: 120 } })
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
  @Throttle({ default: { ttl: 60_000, limit: 120 } })
  @Get(':token/informe-ejecutivo/estado')
  estadoInformeEjecutivo(@Param('token') token: string) {
    return this.encuestasService.estadoEjecutivo(token);
  }

  // Descarga pública del Informe Ejecutivo (PDF), autorizada por el token (la
  // usa el botón en la página de Resultados). El Ejecutivo es gratuito.
  @Auditoria('EXPORTAR', 'informes_generados')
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
