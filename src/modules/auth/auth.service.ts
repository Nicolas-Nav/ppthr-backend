import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomBytes } from 'crypto';
import * as bcrypt from 'bcrypt';
import { UsuariosService } from '../usuarios/usuarios.service';
import { LoginDto } from './dto/login.dto';

// Mismo mensaje para todos los fallos: no se revela si el correo existe, si la
// cuenta está pendiente de activación o si la contraseña es incorrecta.
const CREDENCIALES_INVALIDAS = 'Correo o contraseña incorrectos';

@Injectable()
export class AuthService {
  /**
   * Hash señuelo contra el que se compara cuando el usuario no existe o aún no
   * tiene contraseña.
   *
   * Sin esto, `bcrypt.compare` solo corría si la cuenta existía: un correo
   * registrado tardaba ~100 ms y uno inexistente ~5 ms, diferencia medible
   * desde fuera aun con el rate limit. Junto con el mensaje distinto de
   * "cuenta no activada", permitía enumerar correos con cuenta en PPT HR —y
   * peor, identificar los pendientes de activar, que son el blanco ideal de un
   * phishing "activa tu cuenta" porque la víctima está esperando ese correo
   * (hallazgo F-09).
   *
   * Se genera al arrancar, con el mismo coste que un hash real.
   */
  private readonly hashSenuelo = bcrypt.hashSync(
    randomBytes(32).toString('hex'),
    12,
  );

  constructor(
    private readonly usuariosService: UsuariosService,
    private readonly jwtService: JwtService,
  ) {}

  async login(dto: LoginDto) {
    const usuario = await this.usuariosService.findByCorreo(dto.correo);

    // Se compara SIEMPRE, exista o no la cuenta y tenga o no contraseña: el
    // coste de CPU —y por tanto el tiempo de respuesta— es el mismo.
    const hash = usuario?.passwordHash ?? this.hashSenuelo;
    const passwordValido = await this.usuariosService.validarPassword(
      dto.password,
      hash,
    );

    if (!usuario || !usuario.passwordHash || !passwordValido) {
      throw new UnauthorizedException(CREDENCIALES_INVALIDAS);
    }

    const payload = {
      sub: usuario.id,
      rol: usuario.rol,
      clienteSuiteId: usuario.clienteSuiteId,
      nombre: usuario.nombre,
      correo: usuario.correo,
      // Versión de sesión: JwtStrategy la valida contra la BD en cada request.
      ver: usuario.tokenVersion,
    };
    return { accessToken: this.jwtService.sign(payload) };
  }
}
