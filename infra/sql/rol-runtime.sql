-- ═══════════════════════════════════════════════════════════════════════════
-- Rol de ejecución restringido (H-03)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- El problema. `registro_auditoria` se diseñó como tabla de solo inserción, y
-- su migración hace `REVOKE UPDATE, DELETE ... FROM PUBLIC`. Pero eso es
-- inoperante en producción: PostgreSQL **nunca** aplica un REVOKE al DUEÑO del
-- objeto, y el dueño es el mismo rol con el que se conecta la aplicación
-- (`ppthr_app` crea las tablas al correr `prisma migrate deploy`). Es decir: la
-- evidencia que la Ley 21.719 pide poder acreditar la puede borrar el mismo
-- proceso que la escribe. Un control que parece existir y no existe es peor que
-- no tenerlo, porque nadie lo revisa.
--
-- La solución. Separar el rol que MIGRA (dueño, `ppthr_app`) del rol que SIRVE
-- (`ppthr_app_rt`). La aplicación en Cloud Run usa el segundo, que puede leer y
-- escribir el negocio pero **no** puede alterar ni borrar la auditoría, ni
-- tocar el esquema.
--
-- Beneficio adicional: con este rol, una inyección SQL o un contenedor
-- comprometido tampoco pueden hacer `DROP TABLE` ni `ALTER`.
--
-- ── Cómo se ejecuta ────────────────────────────────────────────────────────
--
--   psql "$DATABASE_URL" -v runtime_password="'LA-CLAVE'" -f infra/sql/rol-runtime.sql
--
-- Con el rol DUEÑO y DESPUÉS de `prisma migrate deploy`, cada vez que una
-- migración cree tablas nuevas. Es idempotente: se puede repetir sin efecto.
--
-- Después hay que apuntar Cloud Run al rol nuevo (ver infra/terraform: la
-- variable db_runtime_password y el DATABASE_URL del servicio).

-- 1. El rol. Si ya existe, solo se le actualiza la clave.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ppthr_app_rt') THEN
    EXECUTE format('CREATE ROLE ppthr_app_rt LOGIN PASSWORD %L', :'runtime_password');
  ELSE
    EXECUTE format('ALTER ROLE ppthr_app_rt PASSWORD %L', :'runtime_password');
  END IF;
END
$$;

-- 2. Conectarse y ver el esquema.
GRANT CONNECT ON DATABASE :"DBNAME" TO ppthr_app_rt;
GRANT USAGE ON SCHEMA public TO ppthr_app_rt;

-- 3. Operar sobre el negocio.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ppthr_app_rt;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ppthr_app_rt;

-- 4. La excepción que le da valor al registro: se puede escribir y leer, no
--    modificar ni borrar. Va DESPUÉS del GRANT de arriba, que es amplio.
REVOKE UPDATE, DELETE ON "registro_auditoria" FROM ppthr_app_rt;

-- 5. Las tablas que cree una migración futura nacen ya con estos permisos, para
--    que nadie tenga que acordarse de volver a correr esto.
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ppthr_app_rt;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO ppthr_app_rt;

-- 6. Comprobación. Debe salir 'f' en update y delete sobre la auditoría.
SELECT
  has_table_privilege('ppthr_app_rt', 'registro_auditoria', 'INSERT') AS puede_insertar,
  has_table_privilege('ppthr_app_rt', 'registro_auditoria', 'SELECT') AS puede_leer,
  has_table_privilege('ppthr_app_rt', 'registro_auditoria', 'UPDATE') AS puede_modificar,
  has_table_privilege('ppthr_app_rt', 'registro_auditoria', 'DELETE') AS puede_borrar;
