/*
  Warnings:

  - Made the column `region` on table `empresas` required. This step will fail if there are existing NULL values in that column.

*/
-- AlterTable
ALTER TABLE "empresas" ALTER COLUMN "region" SET NOT NULL;
