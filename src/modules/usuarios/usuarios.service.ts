import { Injectable } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../../prisma/prisma.service';
import { RolUsuario } from '@prisma/client';

@Injectable()
export class UsuariosService {
  constructor(private readonly prisma: PrismaService) {}

  findByCorreo(correo: string) {
    return this.prisma.usuario.findUnique({ where: { correo } });
  }

  async create(
    nombre: string,
    correo: string,
    password: string,
    rol: RolUsuario,
    clienteSuiteId?: number,
  ) {
    const passwordHash = await bcrypt.hash(password, 10);
    return this.prisma.usuario.create({
      data: { nombre, correo, passwordHash, rol, clienteSuiteId },
    });
  }

  validarPassword(passwordPlano: string, passwordHash: string) {
    return bcrypt.compare(passwordPlano, passwordHash);
  }
}
