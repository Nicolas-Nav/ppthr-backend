# Propuesta: motor de recomendaciones determinístico (sin IA) para Hoja de Ruta y Carta Gantt

**Estado:** en espera de decisión del cliente. No implementado.

## Hallazgo

Revisando `diagnostico.html` (el prototipo/Motor original) se encontró que el contenido de recomendaciones del Plan de Acción / Hoja de Ruta / Carta Gantt **no se genera con IA** — ya existe como datos estáticos, escritos y probados, en el propio HTML:

| Bloque | Líneas (`diagnostico.html`) | Qué contiene |
|---|---|---|
| `REC_DB` | 1632–1708 | 74 recomendaciones específicas por pregunta exacta: `pasos[]`, `plazo`, `resp`, `tools[]` |
| `MITIG_DB` | 1709–1765 | ~52 mitigaciones de multas específicas para brechas de Cumplimiento Legal (cita artículos del Código del Trabajo) |
| `findMitig()` | 1766 | Matchea pregunta → `MITIG_DB` |
| `SUBAREA_REC` | 1780 | ~40 recomendaciones fallback por subárea/tema |
| `CAT_FALLBACK` / `REC_GENERIC` | 1781–1782 | Fallback por dimensión y genérico final |
| `SUG_RULES` | 1800–1880 | ~65 reglas por keyword (regex) → una frase corta de sugerencia, citando leyes específicas (Ley 21.220 teletrabajo, Ley Bustos, Ley 20.348, Ley Karin, DS 594, REL, F30-1, etc.) |
| `findRec(pregunta, catKey)` | 1788 | Cascada de fallback: pregunta exacta → subárea → dimensión → genérico |
| `brechaSugerencia(q, catKey)` | 1882 | Cascada: `SUG_RULES` → `findRec().pasos[0]` → frase genérica |

Confirmado (búsqueda exhaustiva): **0 menciones** de Claude/OpenAI/GPT en `diagnostico.html`. Este motor de reglas es el mecanismo completo y único usado hoy para armar Informe Ejecutivo (Word/PDF), Hoja de Ruta (PPT) y Carta Gantt (Excel) — todo client-side, sin backend ni IA. El único punto de integración con IA en todo el proyecto original está en `Marco-estrategico_v10.html` (`AI_ENDPOINT`, línea 529), para la revisión de coherencia del Marco Estratégico — que ya está construida en el backend actual.

### Cómo se usa (pipeline)

`collectBrechas()` → `exportRows()` recorre las 8 dimensiones, toma las respuestas marcadas como brecha, y arma una fila por brecha combinando `findRec()` + `brechaSugerencia()`. Esa misma lista de filas alimenta los 3 formatos de documento (cada uno solo cambia el renderer: HTML-Word, `pptxgenjs`, o XML-Excel).

## Comparación con el enfoque actual del backend

Hoy `ppthr-backend` genera Hoja de Ruta y Carta Gantt pidiéndole a Claude que **invente** el contenido desde cero (`PROMPT_HOJA_RUTA`, `PROMPT_CARTA_GANTT` en `src/modules/claude/claude.prompts.ts`), a partir del JSON del diagnóstico.

| | Motor determinístico (HTML) | IA generando desde cero (backend actual) |
|---|---|---|
| Costo | Gratis | Consume tokens de la API de Claude en cada informe |
| Disponibilidad | Siempre (no depende de saldo/API) | Bloqueado hoy por saldo $0 en la cuenta Anthropic |
| Precisión legal | Verificada y probada en producción | Riesgo de alucinar un artículo o plazo mal citado |
| Consistencia | Misma respuesta siempre para la misma brecha | Puede variar entre generaciones |
| Flexibilidad narrativa | Baja (plantillas fijas) | Alta (prosa adaptativa) |

## Recomendación

No es "uno u otro" — combinar:

1. **Hoja de Ruta y Carta Gantt**: usar el motor determinístico tal cual (son básicamente tablas estructuradas — no necesitan redacción libre). Sin IA.
2. **Informe Ejecutivo**: mantener a Claude, pero pasarle el contenido del motor determinístico como contexto/grounding dentro del prompt, en vez de pedirle que invente los pasos y citas legales desde cero. Claude se enfoca en lo que sí aporta: la narrativa, el contexto de mercado, el "por qué importa".

## Si se decide implementar

1. Seedear `REC_DB`, `SUBAREA_REC`, `CAT_FALLBACK`, `REC_GENERIC`, `MITIG_DB`, `SUG_RULES` en Postgres (probablemente como columnas/tabla relacionada a `Pregunta`, ya que `REC_DB`/`SUG_RULES` matchean por texto de pregunta — que ya está normalizado en el banco de 292 preguntas).
2. Portar la lógica de fallback de `findRec()`/`brechaSugerencia()`/`findMitig()` a `InformesService`.
3. Reemplazar `PROMPT_HOJA_RUTA` y `PROMPT_CARTA_GANTT` por construcción directa desde esos datos (sin llamada a Claude).
4. Ajustar `PROMPT_INFORME_EJECUTIVO` para recibir las recomendaciones ya resueltas como contexto, no para inventarlas.

## Relacionado

También se detectó (pendiente, no cubierto por este documento): `planStatus` — seguimiento de estado (Pendiente/En progreso/Hecho) por ítem del plan de acción, hoy solo persistido en `localStorage` del navegador en el prototipo, sin equivalente en el backend actual.
