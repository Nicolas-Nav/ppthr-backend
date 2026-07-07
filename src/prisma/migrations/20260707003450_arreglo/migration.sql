/*
  Warnings:

  - You are about to drop the column `empresaId` on the `marco_estrategico` table. All the data in the column will be lost.
  - You are about to drop the column `empresaId` on the `usuarios` table. All the data in the column will be lost.
  - A unique constraint covering the columns `[clienteSuiteId]` on the table `marco_estrategico` will be added. If there are existing duplicate values, this will fail.
  - Added the required column `clienteSuiteId` to the `marco_estrategico` table without a default value. This is not possible if the table is not empty.

*/
-- DropForeignKey
ALTER TABLE "marco_estrategico" DROP CONSTRAINT "marco_estrategico_empresaId_fkey";

-- DropForeignKey
ALTER TABLE "usuarios" DROP CONSTRAINT "usuarios_empresaId_fkey";

-- DropIndex
DROP INDEX "empresas_rut_key";

-- DropIndex
DROP INDEX "marco_estrategico_empresaId_key";

-- AlterTable
ALTER TABLE "diagnosticos" ALTER COLUMN "estado" SET DEFAULT 'FORMULARIO';

-- AlterTable
ALTER TABLE "informes_generados" ADD COLUMN     "solicitudId" INTEGER;

-- AlterTable
ALTER TABLE "marco_estrategico" DROP COLUMN "empresaId",
ADD COLUMN     "clienteSuiteId" INTEGER NOT NULL;

-- AlterTable
ALTER TABLE "usuarios" DROP COLUMN "empresaId",
ADD COLUMN     "clienteSuiteId" INTEGER;

-- CreateTable
CREATE TABLE "clientes_suite" (
    "id" SERIAL NOT NULL,
    "empresaId" INTEGER NOT NULL,
    "razonSocial" TEXT NOT NULL,
    "rut" TEXT NOT NULL,
    "contacto" TEXT NOT NULL,
    "correo" TEXT NOT NULL,
    "fechaAlta" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "clientes_suite_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "clientes_suite_empresaId_key" ON "clientes_suite"("empresaId");

-- CreateIndex
CREATE INDEX "diagnosticos_empresaId_idx" ON "diagnosticos"("empresaId");

-- CreateIndex
CREATE INDEX "empresas_rut_idx" ON "empresas"("rut");

-- CreateIndex
CREATE INDEX "informes_generados_diagnosticoId_idx" ON "informes_generados"("diagnosticoId");

-- CreateIndex
CREATE UNIQUE INDEX "marco_estrategico_clienteSuiteId_key" ON "marco_estrategico"("clienteSuiteId");

-- CreateIndex
CREATE INDEX "solicitudes_empresaId_idx" ON "solicitudes"("empresaId");

-- AddForeignKey
ALTER TABLE "informes_generados" ADD CONSTRAINT "informes_generados_solicitudId_fkey" FOREIGN KEY ("solicitudId") REFERENCES "solicitudes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clientes_suite" ADD CONSTRAINT "clientes_suite_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usuarios" ADD CONSTRAINT "usuarios_clienteSuiteId_fkey" FOREIGN KEY ("clienteSuiteId") REFERENCES "clientes_suite"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marco_estrategico" ADD CONSTRAINT "marco_estrategico_clienteSuiteId_fkey" FOREIGN KEY ("clienteSuiteId") REFERENCES "clientes_suite"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
