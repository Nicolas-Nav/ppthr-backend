/*
  Warnings:

  - You are about to drop the column `region` on the `empresas` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "empresas" DROP COLUMN "region",
ADD COLUMN     "areaServicio" TEXT,
ADD COLUMN     "industriaCliente" TEXT,
ADD COLUMN     "telefono" TEXT;
