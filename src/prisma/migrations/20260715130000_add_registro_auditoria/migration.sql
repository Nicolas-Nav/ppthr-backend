-- CreateEnum
CREATE TYPE "AccionAuditoria" AS ENUM ('CREAR', 'LEER', 'ACTUALIZAR', 'ELIMINAR', 'EXPORTAR');

-- CreateTable
CREATE TABLE "registro_auditoria" (
    "id" SERIAL NOT NULL,
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "usuarioId" INTEGER,
    "clienteSuiteId" INTEGER,
    "accion" "AccionAuditoria" NOT NULL,
    "recurso" TEXT NOT NULL,
    "recursoId" TEXT,
    "ip" TEXT,

    CONSTRAINT "registro_auditoria_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "registro_auditoria_recurso_recursoId_idx" ON "registro_auditoria"("recurso", "recursoId");

-- CreateIndex
CREATE INDEX "registro_auditoria_usuarioId_idx" ON "registro_auditoria"("usuarioId");

-- Solo inserción (SEG-02): quita UPDATE/DELETE a PUBLIC para que nadie pueda
-- modificar ni borrar evidencia ya escrita. Nota: el dueño de la tabla conserva
-- sus privilegios; el aislamiento real en producción requiere que la app se
-- conecte con un rol restringido (decisión de infraestructura).
REVOKE UPDATE, DELETE ON "registro_auditoria" FROM PUBLIC;
