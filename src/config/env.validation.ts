import { plainToInstance } from 'class-transformer';
import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MinLength,
  Validate,
  ValidateIf,
  ValidatorConstraint,
  type ValidatorConstraintInterface,
  validateSync,
} from 'class-validator';

/**
 * Una o varias URL https separadas por coma.
 *
 * Se comprueba trozo a trozo en vez de con una sola expresión regular: la que
 * había (`^https://[^,\s]+(,https://[^,\s]+)*$`) llevaba un cuantificador
 * dentro de otro, que es el patrón que abre la puerta a un ReDoS. Partir por
 * coma es lineal con el número de orígenes y además se lee mejor.
 */
@ValidatorConstraint({ name: 'origenesHttps', async: false })
export class OrigenesHttps implements ValidatorConstraintInterface {
  validate(valor: unknown): boolean {
    if (typeof valor !== 'string' || valor.trim() === '') return false;
    return valor
      .split(',')
      .map((o) => o.trim())
      .every((o) => o.length > 0 && /^https:\/\/\S+$/.test(o));
  }

  defaultMessage(): string {
    return 'CORS_ORIGIN debe ser una o más URL https separadas por coma';
  }
}

/**
 * Valida las variables de entorno al arrancar.
 *
 * Antes esto estaba repartido: `JWT_SECRET` se comprobaba en dos sitios
 * (auth.module y jwt.strategy), `CLAUDE_API_KEY` en el constructor de su
 * servicio, y `DATABASE_URL` en ninguno — fallaba al conectar, a mitad de la
 * primera petición. Centralizarlo cambia "el contenedor arranca y se rompe
 * cuando alguien lo usa" por "el contenedor no arranca y el log dice qué
 * falta", que en Cloud Run es la diferencia entre un despliegue que se revierte
 * solo y uno que sirve errores.
 *
 * Solo se valida lo que hace falta para funcionar. Lo opcional (SMTP,
 * ADMIN_EMAIL) queda fuera a propósito: sin correo la app degrada pero sirve, y
 * un arranque que exige SMTP impediría levantarla en local.
 */
class VariablesEntorno {
  @IsString()
  @IsNotEmpty({ message: 'DATABASE_URL es obligatoria' })
  DATABASE_URL!: string;

  // 32 caracteres es el mínimo razonable para HS256. El "changeme" del
  // .env.example no llega, que es justo lo que se quiere atrapar.
  @IsString()
  @MinLength(32, {
    message: 'JWT_SECRET debe tener al menos 32 caracteres (usa uno aleatorio)',
  })
  JWT_SECRET!: string;

  @IsString()
  @IsNotEmpty({ message: 'CLAUDE_API_KEY es obligatoria' })
  CLAUDE_API_KEY!: string;

  @IsOptional()
  @IsIn(['development', 'test', 'production'])
  NODE_ENV?: string;

  /**
   * En producción estas dos no son comodidad, son seguridad (H-12).
   *
   * `CORS_ORIGIN` sostiene la barrera de origen (CORS + CsrfGuard). Si falta, el
   * sistema falla cerrado —correcto— pero el síntoma es "la app no funciona" sin
   * decir por qué.
   *
   * `FRONTEND_URL` es peor si falta: los correos de invitación y de
   * recuperación salen apuntando a `http://localhost:3000/...`, así que el
   * usuario no puede entrar Y el token queda gastado, circulando por correo.
   */
  // Se valida con una función y no con una expresión regular: la que había
  // (`^https://[^,\s]+(,https://[^,\s]+)*$`) llevaba un cuantificador dentro de
  // otro, que es el patrón que da pie a un ReDoS. Partir por coma y comprobar
  // cada trozo es lineal y además se lee mejor.
  @ValidateIf((v: VariablesEntorno) => v.NODE_ENV === 'production')
  @IsString()
  @Validate(OrigenesHttps)
  CORS_ORIGIN?: string;

  @ValidateIf((v: VariablesEntorno) => v.NODE_ENV === 'production')
  @IsString()
  @Matches(/^https:\/\/[^\s]+$/, {
    message: 'FRONTEND_URL debe ser la URL https del frontend',
  })
  FRONTEND_URL?: string;

  // Borrado permanente de datos: solo "true" lo activa. Se valida el valor
  // para que un "1" o un "yes" no se lea en silencio como false y alguien crea
  // que la retención está corriendo cuando no lo está.
  @IsOptional()
  @IsIn(['true', 'false'])
  RETENCION_BORRADO_AUTOMATICO?: string;
}

export function validarEntorno(config: Record<string, unknown>) {
  const validado = plainToInstance(VariablesEntorno, config, {
    enableImplicitConversion: false,
  });
  const errores = validateSync(validado, { skipMissingProperties: false });

  if (errores.length > 0) {
    const detalle = errores
      .map((e) => Object.values(e.constraints ?? {}).join('; '))
      .join('\n  · ');
    throw new Error(
      `Configuración inválida, la aplicación no puede arrancar:\n  · ${detalle}`,
    );
  }
  // Se devuelve `config` y no la instancia: ConfigModule usa el retorno como
  // fuente, y la clase solo declara las variables validadas — devolverla
  // borraría todas las demás (SMTP_*, PORT, CORS_ORIGIN…).
  return config;
}
