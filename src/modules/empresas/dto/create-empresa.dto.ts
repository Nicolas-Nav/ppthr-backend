import {
  Equals,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { VERSIONES_CONOCIDAS } from '../../../common/politica';
import { RutValido } from '../../../common/validators/rut-valido.decorator';

export class CreateEmpresaDto {
  @IsString({ message: 'La razón social debe ser texto.' })
  @IsNotEmpty({ message: 'La razón social es obligatoria.' })
  @MaxLength(150, { message: 'La razón social es demasiado larga.' })
  razonSocial!: string;

  @RutValido()
  rut!: string;

  @IsString({ message: 'El tamaño debe ser texto.' })
  @IsNotEmpty({ message: 'El tamaño de la empresa es obligatorio.' })
  @MaxLength(80)
  tamano!: string;

  @IsString({ message: 'El sector debe ser texto.' })
  @IsNotEmpty({ message: 'El sector es obligatorio.' })
  @MaxLength(120)
  sector!: string;

  @IsString({ message: 'El rubro debe ser texto.' })
  @IsNotEmpty({ message: 'El rubro es obligatorio.' })
  @MaxLength(150, { message: 'El rubro es demasiado largo.' })
  rubro!: string;

  @IsInt({ message: 'El número de trabajadores debe ser un número entero.' })
  @Min(1, { message: 'El número de trabajadores debe ser al menos 1.' })
  nTrabajadores!: number;

  @IsString({ message: 'El nombre de contacto debe ser texto.' })
  @IsNotEmpty({ message: 'El nombre de contacto es obligatorio.' })
  @MaxLength(150, { message: 'El nombre de contacto es demasiado largo.' })
  contacto!: string;

  @IsEmail({}, { message: 'El correo no es válido.' })
  @MaxLength(254)
  correo!: string;

  @IsString({ message: 'La región debe ser texto.' })
  @IsNotEmpty({ message: 'La región es obligatoria.' })
  @MaxLength(80)
  region!: string;

  @IsOptional()
  @IsString({ message: 'El teléfono debe ser texto.' })
  @MaxLength(30)
  telefono?: string;

  @IsOptional()
  @IsString({ message: 'El área de servicio debe ser texto.' })
  @MaxLength(120)
  areaServicio?: string;

  @IsOptional()
  @IsString({ message: 'La industria del cliente debe ser texto.' })
  @MaxLength(120)
  industriaCliente?: string;

  // @MaxLength en todos los campos de texto: sin tope, un `razonSocial` de miles
  // de caracteres entra al prompt de Claude (prompt injection, F-06) y al HTML
  // del correo que recibe el admin.
  // Consentimiento Ley 21.719: obligatorio. Debe llegar en true — sin él no se
  // crea la empresa (la fecha se estampa en el servicio, no la manda el cliente).
  @IsBoolean({ message: 'El consentimiento debe ser un valor booleano.' })
  @Equals(true, {
    message: 'Debes aceptar la Política de Privacidad para continuar.',
  })
  aceptoPrivacidad!: boolean;

  // Se valida contra la lista conocida, pero lo que se GUARDA es la versión
  // vigente del servidor (ver empresas.service.ts): este campo solo confirma
  // que el frontend está mostrando la política que corresponde.
  @IsIn(VERSIONES_CONOCIDAS, {
    message: 'La versión de la política de privacidad no es válida.',
  })
  versionPolitica!: string;
}
