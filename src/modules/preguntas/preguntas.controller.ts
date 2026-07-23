import { Controller, Get, Header, Query } from '@nestjs/common';
import { PreguntasService } from './preguntas.service';

@Controller('preguntas')
export class PreguntasController {
  constructor(private readonly preguntasService: PreguntasService) {}

  // Las preguntas son estáticas: se permite cachearlas en el navegador 1 hora
  // (además del cache en memoria del servidor).
  @Header('Cache-Control', 'public, max-age=3600')
  @Get()
  findAll(@Query('dimension') dimension?: string) {
    return dimension
      ? this.preguntasService.findByDimension(dimension)
      : this.preguntasService.findAll();
  }
}
