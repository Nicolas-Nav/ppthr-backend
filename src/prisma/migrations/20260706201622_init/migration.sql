-- CreateEnum
CREATE TYPE "RolUsuario" AS ENUM ('ADMIN', 'EMPRESA');

-- CreateEnum
CREATE TYPE "EstadoDiagnostico" AS ENUM ('INICIADO', 'COMPLETADO');

-- CreateEnum
CREATE TYPE "TipoRespuesta" AS ENUM ('ESCALA_1_5', 'CUMPLIMIENTO');

-- CreateEnum
CREATE TYPE "ValorCumplimiento" AS ENUM ('CUMPLE', 'NO_CUMPLE', 'NA');

-- CreateEnum
CREATE TYPE "TipoInforme" AS ENUM ('EJECUTIVO', 'HOJA_RUTA', 'GANTT');

-- CreateEnum
CREATE TYPE "EstadoInforme" AS ENUM ('GENERADO', 'ACTIVADO');

-- CreateEnum
CREATE TYPE "TipoServicio" AS ENUM ('PLAN_ACCION', 'ACOMPANAMIENTO');

-- CreateEnum
CREATE TYPE "EstadoSolicitud" AS ENUM ('SOLICITADO', 'CONFIRMADO', 'PAGADO');

-- CreateTable
CREATE TABLE "empresas" (
    "id" SERIAL NOT NULL,
    "razonSocial" TEXT NOT NULL,
    "rut" TEXT NOT NULL,
    "tamano" TEXT NOT NULL,
    "sector" TEXT NOT NULL,
    "rubro" TEXT NOT NULL,
    "nTrabajadores" INTEGER NOT NULL,
    "contacto" TEXT NOT NULL,
    "correo" TEXT NOT NULL,
    "region" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "empresas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usuarios" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "correo" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "rol" "RolUsuario" NOT NULL,
    "empresaId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "usuarios_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "diagnosticos" (
    "id" SERIAL NOT NULL,
    "empresaId" INTEGER NOT NULL,
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "estado" "EstadoDiagnostico" NOT NULL DEFAULT 'INICIADO',
    "madurezGlobalPct" DECIMAL(65,30),
    "nivelGlobal" INTEGER,
    "tokenContinuacion" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "diagnosticos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "preguntas" (
    "id" SERIAL NOT NULL,
    "dimension" TEXT NOT NULL,
    "subarea" TEXT NOT NULL,
    "texto" TEXT NOT NULL,
    "tipoRespuesta" "TipoRespuesta" NOT NULL,
    "orden" INTEGER NOT NULL,
    "articuloLegal" TEXT,
    "gravedad" TEXT,
    "multaUtmMin" INTEGER,
    "multaUtmMax" INTEGER,

    CONSTRAINT "preguntas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "respuestas_diagnostico" (
    "id" SERIAL NOT NULL,
    "diagnosticoId" INTEGER NOT NULL,
    "preguntaId" INTEGER NOT NULL,
    "valorEscala" INTEGER,
    "valorCumplimiento" "ValorCumplimiento",
    "esBrecha" BOOLEAN NOT NULL DEFAULT false,
    "esFortaleza" BOOLEAN NOT NULL DEFAULT false,
    "dimension" TEXT NOT NULL,

    CONSTRAINT "respuestas_diagnostico_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dimension_resultados" (
    "id" SERIAL NOT NULL,
    "diagnosticoId" INTEGER NOT NULL,
    "dimension" TEXT NOT NULL,
    "porcentaje" DECIMAL(65,30) NOT NULL,
    "nivel" INTEGER NOT NULL,

    CONSTRAINT "dimension_resultados_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "informes_generados" (
    "id" SERIAL NOT NULL,
    "diagnosticoId" INTEGER NOT NULL,
    "tipo" "TipoInforme" NOT NULL,
    "contenidoJson" JSONB NOT NULL,
    "estado" "EstadoInforme" NOT NULL DEFAULT 'GENERADO',
    "fechaGeneracion" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "informes_generados_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "solicitudes" (
    "id" SERIAL NOT NULL,
    "empresaId" INTEGER NOT NULL,
    "tipoServicio" "TipoServicio" NOT NULL,
    "estado" "EstadoSolicitud" NOT NULL DEFAULT 'SOLICITADO',
    "montoUf" DECIMAL(65,30) NOT NULL,
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "solicitudes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marco_estrategico" (
    "id" SERIAL NOT NULL,
    "empresaId" INTEGER NOT NULL,
    "mision" TEXT,
    "vision" TEXT,
    "propuestaValor" TEXT,
    "foda" JSONB,
    "valores" JSONB,
    "objetivos" JSONB,
    "estrategias" JSONB,
    "kpis" JSONB,
    "ultimaEdicion" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "marco_estrategico_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "empresas_rut_key" ON "empresas"("rut");

-- CreateIndex
CREATE UNIQUE INDEX "usuarios_correo_key" ON "usuarios"("correo");

-- CreateIndex
CREATE UNIQUE INDEX "diagnosticos_tokenContinuacion_key" ON "diagnosticos"("tokenContinuacion");

-- CreateIndex
CREATE INDEX "respuestas_diagnostico_preguntaId_esBrecha_idx" ON "respuestas_diagnostico"("preguntaId", "esBrecha");

-- CreateIndex
CREATE UNIQUE INDEX "respuestas_diagnostico_diagnosticoId_preguntaId_key" ON "respuestas_diagnostico"("diagnosticoId", "preguntaId");

-- CreateIndex
CREATE UNIQUE INDEX "marco_estrategico_empresaId_key" ON "marco_estrategico"("empresaId");

-- AddForeignKey
ALTER TABLE "usuarios" ADD CONSTRAINT "usuarios_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "diagnosticos" ADD CONSTRAINT "diagnosticos_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "respuestas_diagnostico" ADD CONSTRAINT "respuestas_diagnostico_diagnosticoId_fkey" FOREIGN KEY ("diagnosticoId") REFERENCES "diagnosticos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "respuestas_diagnostico" ADD CONSTRAINT "respuestas_diagnostico_preguntaId_fkey" FOREIGN KEY ("preguntaId") REFERENCES "preguntas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dimension_resultados" ADD CONSTRAINT "dimension_resultados_diagnosticoId_fkey" FOREIGN KEY ("diagnosticoId") REFERENCES "diagnosticos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "informes_generados" ADD CONSTRAINT "informes_generados_diagnosticoId_fkey" FOREIGN KEY ("diagnosticoId") REFERENCES "diagnosticos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "solicitudes" ADD CONSTRAINT "solicitudes_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marco_estrategico" ADD CONSTRAINT "marco_estrategico_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
