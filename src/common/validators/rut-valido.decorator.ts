import { applyDecorators } from '@nestjs/common';
import { IsString, IsNotEmpty, Validate } from 'class-validator';
import type {
  ValidatorConstraintInterface,
  ValidationArguments,
} from 'class-validator';
import { ValidatorConstraint } from 'class-validator';
import { rutEsValido } from '../rut';

// Hasta ago-2026 el RUT solo tenía @IsString + @IsNotEmpty en el DTO: el
// frontend validaba el dígito verificador pero el backend aceptaba cualquier
// texto, así que bastaba con llamar la API directo para guardar basura
// (verificado en producción: "esto-no-es-un-rut" se guardó con 201).
@ValidatorConstraint({ name: 'rutValido', async: false })
class RutValidoConstraint implements ValidatorConstraintInterface {
  validate(valor: unknown): boolean {
    return typeof valor === 'string' && rutEsValido(valor);
  }

  defaultMessage(args: ValidationArguments): string {
    return `El ${args.property} no es válido: revisa el número y el dígito verificador.`;
  }
}

export function RutValido() {
  return applyDecorators(
    IsString({ message: 'El RUT debe ser texto.' }),
    IsNotEmpty({ message: 'El RUT es obligatorio.' }),
    Validate(RutValidoConstraint),
  );
}
