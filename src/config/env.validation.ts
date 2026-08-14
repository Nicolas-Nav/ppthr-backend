import { plainToInstance } from 'class-transformer';
import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MinLength,
  validateSync,
} from 'class-validator';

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
