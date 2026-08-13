-- Los tokens de activación y reset pasan a guardarse hasheados (SHA-256, F-01b
-- del análisis de seguridad). Los que estén pendientes dejan de calzar, así que
-- se limpian: el usuario recibe "invitación inválida o expirada" y pide una
-- nueva, en vez de quedar con un enlace que falla sin explicación.
--
-- No se pierden cuentas: solo se invalidan enlaces en vuelo (7 días de vida los
-- de invitación, 1 hora los de reset).
UPDATE "usuarios"
SET "tokenActivacion" = NULL,
    "tokenActivacionExpira" = NULL,
    "tokenReset" = NULL,
    "tokenResetExpira" = NULL
WHERE "tokenActivacion" IS NOT NULL
   OR "tokenReset" IS NOT NULL;
