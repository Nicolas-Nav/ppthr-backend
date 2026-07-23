import { ForbiddenException, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { ActualizarMarcoEstrategicoDto } from './dto/actualizar-marco-estrategico.dto';
import type { JwtPayload } from '../auth/jwt.strategy';

@Injectable()
export class MarcoEstrategicoService {
  constructor(private readonly prisma: PrismaService) {}

  // Un usuario EMPRESA solo puede ver/editar su propio Marco Estratégico.
  private assertPropietario(user: JwtPayload, clienteSuiteId: number) {
    if (user.rol === 'EMPRESA' && user.clienteSuiteId !== clienteSuiteId) {
      throw new ForbiddenException('No tienes acceso a este recurso');
    }
  }

  obtenerPorClienteSuite(clienteSuiteId: number, user: JwtPayload) {
    this.assertPropietario(user, clienteSuiteId);
    return this.prisma.marcoEstrategico.findUnique({
      where: { clienteSuiteId },
    });
  }

  // Es un documento vivo (1:1 con ClienteSuite): se crea la primera vez que
  // se guarda y después se va actualizando, nunca se crea una fila nueva.
  actualizar(
    clienteSuiteId: number,
    dto: ActualizarMarcoEstrategicoDto,
    user: JwtPayload,
  ) {
    this.assertPropietario(user, clienteSuiteId);
    const datos = dto as Prisma.MarcoEstrategicoUncheckedCreateInput;
    return this.prisma.marcoEstrategico.upsert({
      where: { clienteSuiteId },
      create: { ...datos, clienteSuiteId },
      update: { ...datos, ultimaEdicion: new Date() },
    });
  }
}
