import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { TokenCabecera } from '../../common/token-cabecera';
import { UsuariosService } from './usuarios.service';
import { CrearUsuarioDto } from './dto/crear-usuario.dto';
import { InvitarUsuarioDto } from './dto/invitar-usuario.dto';
import { ActivarUsuarioDto } from './dto/activar-usuario.dto';
import { RecuperarPasswordDto } from './dto/recuperar-password.dto';
import { RestablecerPasswordDto } from './dto/restablecer-password.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { Auditoria } from '../../common/decorators/auditoria.decorator';

@Controller('usuarios')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class UsuariosController {
  constructor(private readonly usuariosService: UsuariosService) {}

  @Post()
  @Auditoria('CREAR', 'usuarios')
  create(@Body() dto: CrearUsuarioDto) {
    return this.usuariosService.create(dto);
  }

  // Envía la invitación de cuenta a la empresa (crea el usuario sin contraseña).
  @Post('invitar')
  @Auditoria('CREAR', 'usuarios')
  invitar(@Body() dto: InvitarUsuarioDto) {
    return this.usuariosService.invitar(dto.clienteSuiteId);
  }
}

// Activación pública (sin login): el cliente abre el link del correo y define
// su contraseña. Va en un controller aparte para no heredar los guards de admin.
@Controller('usuarios')
export class ActivacionController {
  constructor(private readonly usuariosService: UsuariosService) {}

  // El token va en la cabecera, no en el path (H-01): Cloud Run registra la
  // URL completa de cada petición y ahí quedaba un token de activación válido
  // durante 7 días, a la vista de cualquiera con acceso a los logs.
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  @Get('activacion')
  datos(@TokenCabecera() token: string) {
    return this.usuariosService.datosActivacion(token);
  }

  @Throttle({ default: { ttl: 60000, limit: 10 } })
  @Post('activar')
  activar(@Body() dto: ActivarUsuarioDto) {
    return this.usuariosService.activar(dto.token, dto.password);
  }

  // Recuperar contraseña: dispara un correo a una dirección arbitraria,
  // límite más estricto que activación (mismo nivel que POST /empresas).
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  @Post('recuperar')
  recuperar(@Body() dto: RecuperarPasswordDto) {
    return this.usuariosService.recuperar(dto.correo);
  }

  // Igual que activación, y acá es peor: el token de reset abre la puerta a
  // tomar la cuenta y vive 1 hora (H-01).
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  @Get('reset')
  datosReset(@TokenCabecera() token: string) {
    return this.usuariosService.datosReset(token);
  }

  @Throttle({ default: { ttl: 60000, limit: 10 } })
  @Post('restablecer')
  restablecer(@Body() dto: RestablecerPasswordDto) {
    return this.usuariosService.restablecer(dto.token, dto.password);
  }
}
