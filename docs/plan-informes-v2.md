# Plan de campos — Informes v2 (alineados a los entregables de Patricio)

Objetivo: que los 3 informes generados por el sistema queden iguales a los ejemplos reales
(`Informes entregables diagnostico/*` — Smart Compliance SpA). Para cada documento se define
el JSON que la IA debe devolver, separando tres orígenes:

- **IA** — lo redacta el modelo (narrativa, acciones SMART, pasos).
- **Determinista** — lo calcula el sistema desde la BD/fórmulas (%, niveles, cifras en $, conteos, fechas). Nunca lo toca la IA.
- **Fijo** — boilerplate en el renderer (método 6R, bio de Patricio, textos de método). No es IA ni depende del diagnóstico.

Leyenda de estado: ✅ ya existe · ➕ nuevo · ✏️ cambia

---

## 1. Informe Ejecutivo (PDF) — ajustes puntuales

La estructura ya coincide. Solo se agregan campos; el grueso es determinista/fijo, con **un solo campo nuevo de IA**.

### JSON de la IA (cambios)
```jsonc
{
  "laEmpresa": "",            // ✅ IA (sin cambios)
  "mercado": "",             // ✅ IA
  "queSignifica": "",        // ✅ IA
  "planAccion": [ ... ],      // ✅ IA
  "fortalezas": [ ... ],      // ✅ IA
  "resumenFortalezas": "",   // ✅ IA
  "conclusion": "",          // ✅ IA
  "pasosASeguir": [           // ➕ IA — lista estructurada del cierre
    { "cuando": "Esta semana", "accion": "" },
    { "cuando": "Este mes", "accion": "" },
    { "cuando": "Meses 2–3", "accion": "" },
    { "cuando": "Meses 4–6", "accion": "" },
    { "cuando": "6–12 meses", "accion": "" }
  ]
}
```

### Lo demás NO es IA
| Campo del ejemplo | Origen | Estado |
|---|---|---|
| Alcance: "273 criterios evaluados en 8 dimensiones" | Determinista (contar respuestas del diagnóstico) | ➕ en `informes.datos.ts` |
| "Quiénes somos → Quién está detrás" (bio Patricio: trayectoria, cargos, formación) | Fijo (renderer) | ➕ constante `BIO_PATRICIO` |
| "Contexto de mercado (referencial)" (EY Work Reimagined 2025, Deloitte / Ley 21.719) | Fijo (renderer) | ➕ constante `CONTEXTO_MERCADO` (2 bullets) |
| Mes 1 "hasta $X M de exposición eliminados" (en tabla horizonte) | Determinista (`multaMaxClp`) | ✏️ inyectar la cifra en `HORIZONTES` |
| "Punto de atención · SST (DS 44)" + tabla (Qué hacer / Quién / A quién pedírselo) | Determinista (se muestra solo si hay brechas de SST) + tabla fija | ➕ opcional (fase 2) |

### Trabajo
- Prompt: agregar `pasosASeguir` al `PROMPT_INFORME_EJECUTIVO` y a su JSON de salida.
- Renderer `renderPdf`: bloque "Pasos a seguir" (sec. 8), bio en "Quiénes somos", caja "Contexto de mercado", cifra en horizonte, alcance con nº de criterios.
- `informes.datos.ts` / service: `nCriterios` (conteo) y, si se hace, flag `tieneBrechasSST`.

---

## 2. Hoja de Ruta (PPTX) — rediseño sobre marco SMART

Hoy es una tabla Acción/Dimensión/Responsable. El ejemplo se estructura en **SMART** con mapa de calor.
Cambia el JSON de la IA y el renderer completo (8 slides).

### JSON de la IA (nuevo)
```jsonc
{
  "portada": { "empresa": "", "nivelMadurezGlobal": "", "fecha": "" },   // ✅

  "accionesPrioritarias": [        // ➕ IA — reemplaza etapa1/2/3, en formato SMART
    {
      "grupo": "CUMPLIMIENTO_LEGAL",  // CUMPLIMIENTO_LEGAL | FUNDAMENTOS | MEDICION
      "accion": "",                    // título corto (ej. "Registro de asistencia")
      "especifico": "",                // S — qué exactamente
      "indicador": "",                 // M — cómo se mide (ej. "100% con registro diario")
      "alcanzable": "",                // A — con qué recurso realista
      "relevante": "",                 // R — por qué importa (ej. "Evita multa DT")
      "plazo": "",                     // T — plazo (ej. "15 días")
      "responsable": ""                // ej. "RR.HH. + Adm."
    }
  ],

  "accionesRecomendables": [        // ➕ IA — "recomendable a futuro / según crezca"
    {
      "accion": "", "especifico": "", "indicador": "",
      "alcanzable": "", "relevante": "", "cuando": ""   // "cuando" en vez de plazo (ej. "~100+ personas")
    }
  ],

  "accionesCondicionales": [        // ➕ IA — "solo si aplica" (ej. sindicato); puede venir vacío
    { "accion": "", "aplicaSi": "" }
  ],

  "cierre": ""                      // ✅
}
```

### Slides y su origen
| # | Slide del ejemplo | Origen |
|---|---|---|
| 1 | Portada (empresa, nivel, fecha, contacto) | IA (portada) + Fijo (contacto) |
| 2 | Método 6R · "dónde estamos" (ESTÁS AQUÍ en paso 4) | Fijo |
| 3 | **Mapa de calor** — 8 dimensiones por nivel/color | Determinista (semáforo con %) |
| 4 | "Cómo leemos cada acción · SMART" + ejemplo | Fijo + toma la 1ª de `accionesPrioritarias` como ejemplo |
| 5 | Vista macro — etapas en el tiempo (Mes 1 / 1-3 / 3-4 / 4+ / 1-2 años) | Fijo (etiquetas) |
| 6 | **Plan SMART prioritario** — tabla S/M/A/R/T + responsable, agrupada por `grupo` | IA (`accionesPrioritarias`) |
| 7 | **Plan SMART recomendable / condicional** | IA (`accionesRecomendables` + `accionesCondicionales`) |
| 8 | Cierre + contacto | IA (cierre) + Fijo |

### Trabajo
- Reescribir `PROMPT_HOJA_RUTA` para pedir SMART (prioritarias/recomendables/condicionales).
- Reescribir `renderPptx`: 8 slides, tabla SMART, mapa de calor (usa el semáforo determinista → hay que pasarle `DatosDeterministas`, igual que al PDF), slides fijos de método/SMART/macro.
- Interface `HojaRutaContenido` nueva.

---

## 3. Carta Gantt (XLSX) — rediseño a tablero de seguimiento

Hoy es una tabla plana de 7 columnas. El ejemplo es un **tablero vivo**: cuadro de mando + paso a paso + estado/%avance + línea de tiempo por meses, en 3 fases.

### JSON de la IA (cambios)
```jsonc
{
  "tareas": [
    {
      "fase": "FASE 1 · CUMPLIMIENTO LEGAL",  // ✏️ una de 3 fases fijas (enum)
      "tarea": "",                              // ✅ título corto
      "pasos": ["1) ...", "2) ...", "3) ..."],  // ➕ IA — paso a paso numerado (lo que falta)
      "dimension": "",                          // ✅
      "prioridad": "Alta | Media | Baja",       // ✅
      "responsable": "",                        // ✅
      "inicioMes": 1,                           // ✅
      "duracionSemanas": 2                       // ✅
    }
  ]
}
```

### Lo nuevo NO es IA
| Elemento del ejemplo | Origen | Estado |
|---|---|---|
| **Cuadro de Mando** (avance global, en curso / pendientes / atrasadas, total, avance por fase) | Determinista (se calcula desde `tareas` + columnas Estado) | ➕ hoja/bloque nuevo |
| Columnas **Estado** (En curso/Pendiente/Atrasado) y **% Avance** | Fijo (arranca "Pendiente" / 0%, el cliente lo actualiza) | ➕ con validación de lista + formato condicional |
| Columnas **Inicio / Días / Fin** (fechas) | Determinista (desde `inicioMes` + `duracionSemanas`, con fecha base) | ➕ calcular |
| **Línea de tiempo visual** por meses (barras Mes 1-3 / 4-6 / 7-12 / Año 2) | Determinista (pintar celdas según inicio+duración) | ➕ |
| Agrupación por 3 fases con encabezado de fase | Determinista (ordenar/agrupar por `fase`) | ✏️ |

### Trabajo
- Prompt `PROMPT_CARTA_GANTT`: agregar `pasos: string[]` y fijar el enum de `fase` (3 fases).
- Reescribir `renderXlsx`: cuadro de mando, columnas nuevas, formato condicional de Estado, barras de tiempo, encabezados de fase, hoja "Indicadores" si se replica el ejemplo.
- Interface `GanttContenido` con `pasos`.

---

## Resumen de esfuerzo y orden sugerido

| Documento | IA nueva | Renderer | Riesgo | Orden |
|---|---|---|---|---|
| Informe Ejecutivo | 1 campo (`pasosASeguir`) | Bajo (agregar bloques) | Bajo | **1º** |
| Carta Gantt | 1 campo (`pasos`) | Alto (tablero completo) | Medio | **2º** |
| Hoja de Ruta | 3 arrays SMART | Alto (8 slides + mapa calor) | Medio | **3º** |

Nota transversal: `renderPptx` y `renderXlsx` hoy no reciben `DatosDeterministas` (sí lo recibe `renderPdf`).
Para el mapa de calor (Hoja de Ruta) y el cuadro de mando/fechas (Gantt) hay que pasárselos, igual que al PDF.
