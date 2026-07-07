import { Controller, Get, Query } from '@nestjs/common';
import { PreguntasService } from './preguntas.service';

@Controller('preguntas')
export class PreguntasController {
  constructor(private readonly preguntasService: PreguntasService) {}

  @Get()
  findAll(@Query('dimension') dimension?: string) {
    return dimension
      ? this.preguntasService.findByDimension(dimension)
      : this.preguntasService.findAll();
  }
}
