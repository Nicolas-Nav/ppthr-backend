import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class PreguntasService {
  constructor(private readonly prisma: PrismaService) {}

  // Ordenar por dimension (alfabético) rompe el orden real del Motor
  // (Marco Estratégico -> ... -> Cumplimiento Legal). El id ya refleja ese
  // orden porque el seed inserta las preguntas en la secuencia original.
  findAll() {
    return this.prisma.pregunta.findMany({
      orderBy: { id: 'asc' },
    });
  }

  findByDimension(dimension: string) {
    return this.prisma.pregunta.findMany({
      where: { dimension },
      orderBy: { orden: 'asc' },
    });
  }
}
