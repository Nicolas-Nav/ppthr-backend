import {
  Equals,
  IsBoolean,
  IsEmail,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';

export class CreateEmpresaDto {
  @IsString({ message: 'La razón social debe ser texto.' })
  @IsNotEmpty({ message: 'La razón social es obligatoria.' })
  razonSocial!: string;

  @IsString({ message: 'El RUT debe ser texto.' })
  @IsNotEmpty({ message: 'El RUT es obligatorio.' })
  rut!: string;

  @IsString({ message: 'El tamaño debe ser texto.' })
  @IsNotEmpty({ message: 'El tamaño de la empresa es obligatorio.' })
  tamano!: string;

  @IsString({ message: 'El sector debe ser texto.' })
  @IsNotEmpty({ message: 'El sector es obligatorio.' })
  sector!: string;

  @IsString({ message: 'El rubro debe ser texto.' })
  @IsNotEmpty({ message: 'El rubro es obligatorio.' })
  rubro!: string;

  @IsInt({ message: 'El número de trabajadores debe ser un número entero.' })
  @Min(1, { message: 'El número de trabajadores debe ser al menos 1.' })
  nTrabajadores!: number;

  @IsString({ message: 'El nombre de contacto debe ser texto.' })
  @IsNotEmpty({ message: 'El nombre de contacto es obligatorio.' })
  contacto!: string;

  @IsEmail({}, { message: 'El correo no es válido.' })
  correo!: string;

  @IsString({ message: 'La región debe ser texto.' })
  @IsNotEmpty({ message: 'La región es obligatoria.' })
  region!: string;

  @IsOptional()
  @IsString({ message: 'El teléfono debe ser texto.' })
  telefono?: string;

  @IsOptional()
  @IsString({ message: 'El área de servicio debe ser texto.' })
  areaServicio?: string;

  @IsOptional()
  @IsString({ message: 'La industria del cliente debe ser texto.' })
  industriaCliente?: string;

  // Consentimiento Ley 21.719: obligatorio. Debe llegar en true — sin él no se
  // crea la empresa (la fecha se estampa en el servicio, no la manda el cliente).
  @IsBoolean({ message: 'El consentimiento debe ser un valor booleano.' })
  @Equals(true, {
    message: 'Debes aceptar la Política de Privacidad para continuar.',
  })
  aceptoPrivacidad!: boolean;

  @IsString({ message: 'La versión de la política debe ser texto.' })
  @IsNotEmpty({ message: 'Falta la versión de la política de privacidad.' })
  versionPolitica!: string;
}
