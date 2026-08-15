# Retención de datos — ppthr MVP

| Tabla | Dato | Plazo | Justificación |
|---|---|---|---|
| empresas | datos de contacto de una empresa interesada | 24 meses desde el último contacto | Coincide con lo que ya dice la Política de Privacidad |
| diagnosticos / respuestas_diagnostico / dimension_resultados | resultado del diagnóstico de la empresa | mientras dure la relación comercial + 24 meses | Igual que empresas |
| clientes_suite / usuarios | datos de la empresa contratante y de sus usuarios con acceso al sistema | mientras dure el contrato + 24 meses después de terminarlo | — |
| registro_auditoria | los eventos de acceso y modificación, **incluida la IP** | **12 meses** ⚠️ **pendiente de confirmar con Patricio** | Ver la nota de abajo: el plazo cambió y la decisión es suya |
| informes_generados | los informes que se generan para cada empresa | igual que el diagnóstico al que pertenecen | — |

## ⚠️ Registro de auditoría: decisión pendiente

Este documento decía **5 años**, con la nota "falta confirmarlo con el cliente".
La re-auditoría del 14-08-2026 (H-13) recomienda **12 meses**, que es lo habitual
para un log de auditoría. **Se implementó 12 meses** (`RetencionService.purgarAuditoria`,
constante `MESES_RETENCION_AUDITORIA`), pero **hay que confirmarlo antes de
desplegar**, porque los dos plazos responden a principios que tiran en direcciones
opuestas:

- **A favor de 12 meses (minimización).** La tabla guarda la **IP** de cada
  operación, incluidas las de las rutas públicas por token. Es un dato personal
  sin plazo declarado, y la Ley 21.719 obliga a limitar el tiempo de tratamiento.
- **A favor de 5 años (responsabilidad proactiva).** Es la evidencia con la que se
  acredita quién accedió a qué. Purgarla pronto reduce lo que se puede demostrar
  ante una fiscalización o al investigar un incidente antiguo.

**Una salida intermedia que no está implementada** y conviene considerar: purgar
solo la **columna `ip`** a los 12 meses y conservar el resto del registro 5 años.
Se queda la trazabilidad de "quién hizo qué y cuándo" y desaparece el dato
personal. Requiere un `UPDATE ... SET ip = NULL` en vez de un `DELETE`.

Cambiar el plazo es cambiar la constante; **el borrado no tiene vuelta atrás**, así
que conviene decidirlo antes del primer despliegue con esta purga activa.

## ⚠️ La purga automática ya NO puede borrar (desde el 15-08-2026)

Desde que la aplicación corre con el rol restringido `ppthr_app_rt` (H-03), no
tiene permiso de `DELETE` sobre `registro_auditoria`. **Es lo que se buscaba**:
la evidencia de auditoría no la puede borrar el mismo proceso que la escribe.

Consecuencia práctica: `RetencionService.purgarAuditoria()` falla cada noche.
**No lo hace en silencio** — registra un error explicando que debe correr como
un job aparte con el rol dueño (ver el `catch` de ese método).

Mientras ese job no exista, **la tabla crece sin límite** y el plazo de
retención declarado más arriba no se está aplicando. Dos salidas:

1. **Un job con el rol dueño** (Cloud Scheduler + un endpoint protegido, o un
   `gcloud sql` programado) que ejecute el `DELETE` con `ppthr_app`.
2. **Purgar solo la columna `ip`** en vez de borrar filas: se conserva la
   trazabilidad y desaparece el dato personal. Requiere `UPDATE`, que el rol
   restringido **tampoco** tiene sobre esa tabla, así que también necesita el
   rol dueño.

### Decisión tomada el 15-08-2026: se deja así

No se monta el job de purga por ahora. Es una decisión consciente, no un olvido:

- La tabla crece **despacio** (una fila por operación auditada) y el MVP tiene
  pocos clientes, así que el volumen no es un problema a corto plazo.
- El control que de verdad pedía la ley —que la evidencia **no la pueda alterar
  ni borrar** el proceso que la escribe— **sí está**, desde H-03.
- Este documento declaraba originalmente **5 años** para esta tabla, que es
  compatible con no purgar todavía.

**Lo que queda sin cumplirse**, y hay que saberlo: la columna `ip` es un dato
personal y sigue sin plazo efectivo de borrado. El principio de minimización de
la Ley 21.719 pide limitarlo.

**Cuándo revisarlo:** al pasar de MVP a operación con clientes reales en volumen,
o antes de diciembre de 2026 (plena vigencia de la ley). Lo más barato entonces
será purgar **solo la columna `ip`** a los 12 meses y conservar el resto: se
mantiene la trazabilidad y desaparece el dato personal.
