-- Reconciliación (ver 20260801220000_reconcilia_historial_migraciones): estas
-- columnas ya estaban en Aiven (aplicadas con `prisma db push` al construir
-- RetencionService) y se marcan "applied" en vez de ejecutarse.

-- AlterTable: fechas de los avisos de borrado por retención (30/14/7/1 día
-- antes), para no duplicarlos si el job corre más de una vez por hito.
ALTER TABLE "empresas" ADD COLUMN "avisoBorrado30En" TIMESTAMP(3);
ALTER TABLE "empresas" ADD COLUMN "avisoBorrado14En" TIMESTAMP(3);
ALTER TABLE "empresas" ADD COLUMN "avisoBorrado7En" TIMESTAMP(3);
ALTER TABLE "empresas" ADD COLUMN "avisoBorrado1En" TIMESTAMP(3);
