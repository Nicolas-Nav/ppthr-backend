-- Revocación de sesiones (F-08 del análisis de seguridad): el JWT lleva esta
-- versión y JwtStrategy la valida contra la BD, así que incrementarla invalida
-- los tokens ya emitidos.
ALTER TABLE "usuarios" ADD COLUMN "tokenVersion" INTEGER NOT NULL DEFAULT 0;
