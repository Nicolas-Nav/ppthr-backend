import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class PreguntasService {
  constructor(private readonly prisma: PrismaService) {}

  findAll() {
    return this.prisma.pregunta.findMany({
      orderBy: [{ dimension: 'asc' }, { orden: 'asc' }],
    });
  }

  findByDimension(dimension: string) {
    return this.prisma.pregunta.findMany({
      where: { dimension },
      orderBy: { orden: 'asc' },
    });
  }
}
