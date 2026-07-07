import { BadRequestException, Injectable } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../../prisma/prisma.service';
import { CrearUsuarioDto } from './dto/crear-usuario.dto';

const SELECT_SIN_PASSWORD = {
  id: true,
  nombre: true,
  correo: true,
  rol: true,
  clienteSuiteId: true,
  createdAt: true,
} as const;

@Injectable()
export class UsuariosService {
  constructor(private readonly prisma: PrismaService) {}

  findByCorreo(correo: string) {
    return this.prisma.usuario.findUnique({ where: { correo } });
  }

  async create(dto: CrearUsuarioDto) {
    if (dto.rol === 'ADMIN' && dto.clienteSuiteId !== undefined) {
      throw new BadRequestException(
        'Un usuario ADMIN no debe tener clienteSuiteId',
      );
    }
    if (dto.rol === 'EMPRESA' && dto.clienteSuiteId === undefined) {
      throw new BadRequestException(
        'Un usuario EMPRESA requiere clienteSuiteId',
      );
    }

    const existente = await this.findByCorreo(dto.correo);
    if (existente) {
      throw new BadRequestException('Ya existe un usuario con ese correo');
    }

    const passwordHash = await bcrypt.hash(dto.password, 10);
    // select explícito: el passwordHash nunca sale de este método.
    return this.prisma.usuario.create({
      data: {
        nombre: dto.nombre,
        correo: dto.correo,
        passwordHash,
        rol: dto.rol,
        clienteSuiteId: dto.clienteSuiteId,
      },
      select: SELECT_SIN_PASSWORD,
    });
  }

  validarPassword(passwordPlano: string, passwordHash: string) {
    return bcrypt.compare(passwordPlano, passwordHash);
  }
}
