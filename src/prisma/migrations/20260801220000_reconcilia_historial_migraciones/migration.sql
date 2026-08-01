-- Migración de reconciliación (NO se ejecuta contra la BD real: se marca
-- "applied" con `prisma migrate resolve`, porque estos cambios ya estaban
-- en Aiven desde antes, aplicados con `prisma db push` sin generar migración).
-- Documenta el estado real detectado por `prisma migrate dev` el 2026-08-01
-- (ver README.md → Pendiente conocido → "Drift en el historial de migraciones").

-- DropTable: el modo "Marco libre" (borrador sin login) se retiró del
-- producto; el modelo ya no existe en schema.prisma pero la tabla seguía en
-- la BD.
DROP TABLE "marco_libre";

-- AlterTable: fecha de cierre del diagnóstico (mide el tiempo de completar).
ALTER TABLE "diagnosticos" ADD COLUMN "completadoEn" TIMESTAMP(3);

-- AlterTable: cuenta por invitación (A2) — password opcional hasta que el
-- cliente la define con el token de activación.
ALTER TABLE "usuarios" ADD COLUMN "tokenActivacion" TEXT;
ALTER TABLE "usuarios" ADD COLUMN "tokenActivacionExpira" TIMESTAMP(3);
ALTER TABLE "usuarios" ALTER COLUMN "passwordHash" DROP NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "usuarios_tokenActivacion_key" ON "usuarios"("tokenActivacion");

-- CreateTable: uso de módulos de la Suite (reporte G).
CREATE TABLE "eventos_uso" (
    "id" SERIAL NOT NULL,
    "clienteSuiteId" INTEGER,
    "modulo" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "eventos_uso_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "eventos_uso_modulo_idx" ON "eventos_uso"("modulo");
