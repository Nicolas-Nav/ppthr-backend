-- CreateTable
CREATE TABLE "marco_libre" (
    "id" SERIAL NOT NULL,
    "token" TEXT NOT NULL,
    "contenido" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "marco_libre_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "marco_libre_token_key" ON "marco_libre"("token");
