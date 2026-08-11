import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Sonda de salud.
 *
 * Cloud Run, si no se le da una ruta, se conforma con que el puerto acepte
 * conexiones TCP: el contenedor puede estar "sano" con la base caída y seguir
 * recibiendo tráfico. Acá se toca la base de verdad, así que una instancia que
 * no puede consultar deja de declararse sana.
 *
 * Público y sin rate limit a propósito: si el sondeo compitiera con el tráfico
 * real por la cuota de 100/min, el monitoreo sería la causa de la caída.
 */
@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async check() {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      // Sin detalle: la ruta es pública y el motivo real ya queda en el log
      // del filtro global.
      throw new ServiceUnavailableException('Base de datos no disponible');
    }
    return { estado: 'ok', hora: new Date().toISOString() };
  }
}
