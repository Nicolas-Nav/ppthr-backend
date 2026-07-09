import { INestApplication } from '@nestjs/common';
import { RolUsuario } from '@prisma/client';
import { UsuariosService } from '../../src/modules/usuarios/usuarios.service';
import { AuthService } from '../../src/modules/auth/auth.service';

// Crea un usuario (vía service, sin pasar por el guard del controller —
// igual que tendría que hacerse para bootstrapear el primer ADMIN real) y
// devuelve su accessToken JWT para usar en los tests de rutas protegidas.
export async function crearUsuarioYLoguear(
  app: INestApplication,
  correo: string,
  rol: RolUsuario,
  clienteSuiteId?: number,
) {
  const usuariosService = app.get(UsuariosService);
  const authService = app.get(AuthService);
  const password = 'password123';

  await usuariosService.create({
    nombre: `Smoke ${rol}`,
    correo,
    password,
    rol,
    clienteSuiteId,
  });
  const { accessToken } = await authService.login({ correo, password });
  return accessToken;
}
