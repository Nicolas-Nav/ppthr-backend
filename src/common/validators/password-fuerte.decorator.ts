import { applyDecorators } from '@nestjs/common';
import { IsString, Matches, MinLength } from 'class-validator';

// Regla única de contraseña fuerte, compartida por CrearUsuarioDto,
// ActivarUsuarioDto y RestablecerPasswordDto: mínimo 8 caracteres, al menos
// una mayúscula, una minúscula y un número. Sin exigir símbolo (fricción
// innecesaria, guía moderna de NIST). El equivalente en el frontend vive en
// src/lib/password.ts (ppthr-frontend) — mantener ambos en sync.
export const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).+$/;

export function PasswordFuerte() {
  return applyDecorators(
    IsString(),
    MinLength(8, {
      message: 'La contraseña debe tener al menos 8 caracteres.',
    }),
    Matches(PASSWORD_REGEX, {
      message:
        'La contraseña debe tener al menos una mayúscula, una minúscula y un número.',
    }),
  );
}
