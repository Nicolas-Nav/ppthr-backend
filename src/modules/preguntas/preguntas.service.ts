import { Injectable, NotFoundException } from '@nestjs/common';
import type { Pregunta } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class PreguntasService {
  constructor(private readonly prisma: PrismaService) {}

  // Las 194 preguntas son estáticas (solo cambian al re-seedear, que reinicia
  // el proceso y limpia esta cache). Se piden en cada carga de encuesta y en
  // cada respuesta guardada, así que se cachean en memoria para no ir a la BD
  // (Aiven) en cada llamada. Se guardan ordenadas por id (orden real del Motor).
  private cache: Pregunta[] | null = null;

  private async cargar(): Promise<Pregunta[]> {
    if (!this.cache) {
      this.cache = await this.prisma.pregunta.findMany({
        orderBy: { id: 'asc' },
      });
    }
    return this.cache;
  }

  async findAll(): Promise<Pregunta[]> {
    return this.cargar();
  }

  async findByDimension(dimension: string): Promise<Pregunta[]> {
    const todas = await this.cargar();
    return todas
      .filter((p) => p.dimension === dimension)
      .sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0));
  }

  // Reemplaza el findUniqueOrThrow por id (se llama en cada respuesta guardada).
  async findById(id: number): Promise<Pregunta> {
    const todas = await this.cargar();
    const pregunta = todas.find((p) => p.id === id);
    if (!pregunta) throw new NotFoundException('Pregunta no encontrada');
    return pregunta;
  }

  // Por si en el futuro se re-seedea en caliente (hoy no ocurre en el proceso vivo).
  invalidarCache(): void {
    this.cache = null;
  }
}
