import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { UsuariosService } from '../usuarios/usuarios.service';
import { LoginDto } from './dto/login.dto';

@Injectable()
export class AuthService {
  constructor(
    private readonly usuariosService: UsuariosService,
    private readonly jwtService: JwtService,
  ) {}

  async login(dto: LoginDto) {
    const usuario = await this.usuariosService.findByCorreo(dto.correo);
    if (!usuario) throw new UnauthorizedException('Credenciales inválidas');

    // Cuenta creada por invitación pero aún sin contraseña definida.
    if (!usuario.passwordHash) {
      throw new UnauthorizedException(
        'Tu cuenta aún no está activada. Revisa el correo de invitación para crear tu contraseña.',
      );
    }

    const passwordValido = await this.usuariosService.validarPassword(
      dto.password,
      usuario.passwordHash,
    );
    if (!passwordValido)
      throw new UnauthorizedException('Credenciales inválidas');

    const payload = {
      sub: usuario.id,
      rol: usuario.rol,
      clienteSuiteId: usuario.clienteSuiteId,
      nombre: usuario.nombre,
      correo: usuario.correo,
    };
    return { accessToken: this.jwtService.sign(payload) };
  }
}
