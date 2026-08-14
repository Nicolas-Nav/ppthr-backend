-- Ciclo de vida del token de continuación (H-05).
-- AlterTable
ALTER TABLE "diagnosticos" ADD COLUMN     "tokenExpira" TIMESTAMP(3),
ADD COLUMN     "tokenRevocadoEn" TIMESTAMP(3);

-- Backfill de los diagnósticos que ya existen.
--
-- Dejarlos en NULL no sirve: `null` significa "no caduca", así que los enlaces
-- que ya circulan por los buzones seguirían siendo eternos y el hallazgo no se
-- cerraría para nadie que ya tenga uno — que son justamente todos hoy.
--
-- Pero aplicarles los 90 días desde su creación tampoco: a un diagnóstico de
-- hace cuatro meses le caducaría el enlace en el mismo instante del despliegue,
-- y alguien que estuviera respondiendo la encuesta se quedaría fuera sin aviso.
--
-- Solución: 90 días desde la creación, con un piso de 30 días desde hoy. Nadie
-- pierde el acceso de golpe y, a la vez, todos los enlaces terminan teniendo
-- fecha de término.
UPDATE "diagnosticos"
SET "tokenExpira" = GREATEST(
      "createdAt" + INTERVAL '90 days',
      NOW() + INTERVAL '30 days'
    )
WHERE "tokenExpira" IS NULL;

-- Los diagnósticos de empresas que ya son ClienteSuite se revocan de una vez:
-- esas empresas entran con sesión, el enlace público ya no les hace falta.
UPDATE "diagnosticos" d
SET "tokenRevocadoEn" = NOW()
FROM "empresas" e
JOIN "clientes_suite" cs ON cs."empresaId" = e."id"
WHERE d."empresaId" = e."id" AND d."tokenRevocadoEn" IS NULL;
