-- Un RUT = una Empresa. El índice simple sobre rut queda cubierto por el
-- índice único, así que se reemplaza.
DROP INDEX IF EXISTS "empresas_rut_idx";

CREATE UNIQUE INDEX "empresas_rut_key" ON "empresas"("rut");
