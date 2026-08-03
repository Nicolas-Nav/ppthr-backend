-- AlterTable: token de un solo uso para "recuperar contraseña", separado del
-- de invitación (tokenActivacion) porque vence en 1h, no en 7 días.
ALTER TABLE "usuarios" ADD COLUMN "tokenReset" TEXT;
ALTER TABLE "usuarios" ADD COLUMN "tokenResetExpira" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "usuarios_tokenReset_key" ON "usuarios"("tokenReset");
