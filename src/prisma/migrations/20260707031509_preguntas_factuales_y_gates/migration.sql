-- CreateEnum
CREATE TYPE "TipoFactual" AS ENUM ('BOOLEANO', 'SELECCION', 'NUMERICO');

-- CreateEnum
CREATE TYPE "GateTipo" AS ENUM ('MOSTRAR_SI', 'OCULTAR_SI');

-- AlterTable
ALTER TABLE "preguntas" ADD COLUMN     "gateTipo" "GateTipo",
ADD COLUMN     "gateValores" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "hrkey" TEXT,
ADD COLUMN     "nota" TEXT,
ADD COLUMN     "opciones" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "preguntaCondicionId" INTEGER,
ADD COLUMN     "tipoFactual" "TipoFactual";

-- AlterTable
ALTER TABLE "respuestas_diagnostico" ADD COLUMN     "valorFactual" TEXT;

-- AddForeignKey
ALTER TABLE "preguntas" ADD CONSTRAINT "preguntas_preguntaCondicionId_fkey" FOREIGN KEY ("preguntaCondicionId") REFERENCES "preguntas"("id") ON DELETE SET NULL ON UPDATE CASCADE;
