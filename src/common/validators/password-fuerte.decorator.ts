import { applyDecorators } from '@nestjs/common';
import { IsString, Matches, MaxLength, MinLength } from 'class-validator';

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
    // bcrypt trunca en silencio a 72 bytes: sin este tope, una contraseña de
    // 200 caracteres es equivalente a sus primeros 72 (y una de 1 MB es un
    // pequeño DoS de CPU por petición).
    MaxLength(72, {
      message: 'La contraseña no puede superar los 72 caracteres.',
    }),
    Matches(PASSWORD_REGEX, {
      message:
        'La contraseña debe tener al menos una mayúscula, una minúscula y un número.',
    }),
  );
}
