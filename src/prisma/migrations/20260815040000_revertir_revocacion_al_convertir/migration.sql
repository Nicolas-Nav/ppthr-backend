-- Revierte la revocación de tokens al convertir en ClienteSuite (H-05).
--
-- La migración del 14-08 revocó el token de continuación de toda empresa que
-- ya fuera ClienteSuite, y el código lo revocaba en cada conversión nueva. La
-- idea era buena —quien tiene cuenta debería entrar con sesión— pero el hecho
-- era falso: la Suite muestra "Mi diagnóstico" reutilizando el dashboard
-- público, que lee POR EL TOKEN. Resultado: a todo cliente de pago le aparecía
-- "No pudimos cargar tus resultados".
--
-- Se limpia la revocación. Nada vuelve a escribir esta columna hasta que la
-- Suite lea sus resultados con sesión, así que ponerla a NULL es seguro.
--
-- Lo que SÍ sigue: la caducidad a 90 días (tokenExpira), que es lo que de
-- verdad acota el riesgo de un enlace reenviado.
UPDATE "diagnosticos"
SET "tokenRevocadoEn" = NULL
WHERE "tokenRevocadoEn" IS NOT NULL;
