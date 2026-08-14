import { INestApplication } from '@nestjs/common';
import { RolUsuario } from '@prisma/client';
import { UsuariosService } from '../../src/modules/usuarios/usuarios.service';
import { AuthService } from '../../src/modules/auth/auth.service';
import { PrismaService } from '../../src/prisma/prisma.service';

// Crea un usuario (vía service, sin pasar por el guard del controller —
// igual que tendría que hacerse para bootstrapear el primer ADMIN real) y
// devuelve su access token JWT para usar en los tests de rutas protegidas.
export async function crearUsuarioYLoguear(
  app: INestApplication,
  correo: string,
  rol: RolUsuario,
  clienteSuiteId?: number,
) {
  const usuariosService = app.get(UsuariosService);
  const authService = app.get(AuthService);
  const prisma = app.get(PrismaService);
  const password = 'password123';

  // Se borra antes de crear. Los specs limpian sus usuarios en `afterAll`, que
  // no corre si la suite se interrumpe (Ctrl-C, un proceso muerto, un timeout
  // del runner): el usuario queda vivo y TODAS las corridas siguientes fallan
  // en el `beforeAll` con "Ya existe un usuario con ese correo" — un rojo que
  // parece una regresión del código y no lo es. Pasó de verdad.
  //
  // Es seguro porque este helper solo lo usan los tests y siempre con correos
  // de prueba (…-smoke@ppthr.cl, …@smoketest.cl): pedirle "créame este
  // usuario" ya implica que el de antes sobra.
  await prisma.usuario.deleteMany({ where: { correo } });

  await usuariosService.create({
    nombre: `Smoke ${rol}`,
    correo,
    password,
    rol,
    clienteSuiteId,
  });
  // Se llama a crearSesion() y no a login(): desde el MFA, el login de un
  // ADMIN devuelve "hace falta el código" en vez de una sesión, y los specs
  // que solo necesitan un token autenticado no tienen por qué pasar por el
  // segundo factor (para eso está mfa.e2e-spec.ts).
  //
  // Los specs usan el header Bearer: JwtStrategy lo acepta como alternativa a
  // la cookie, así que no hay que simular el navegador.
  const usuario = await prisma.usuario.findUniqueOrThrow({ where: { correo } });
  const { acceso } = await authService.crearSesion(usuario);
  return acceso;
}
