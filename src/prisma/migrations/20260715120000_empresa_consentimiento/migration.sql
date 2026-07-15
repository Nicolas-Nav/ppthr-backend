-- Consentimiento Ley 21.719 en Empresa: se registra al crear la empresa.
ALTER TABLE "empresas" ADD COLUMN "aceptoPrivacidad" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "empresas" ADD COLUMN "versionPolitica" TEXT;
ALTER TABLE "empresas" ADD COLUMN "fechaConsentimiento" TIMESTAMP(3);
