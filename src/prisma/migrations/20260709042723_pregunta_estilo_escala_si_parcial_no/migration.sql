-- CreateEnum
CREATE TYPE "EstiloEscala" AS ENUM ('UNO_A_CINCO', 'SI_PARCIAL_NO');

-- AlterTable
ALTER TABLE "preguntas" ADD COLUMN     "estiloEscala" "EstiloEscala";
