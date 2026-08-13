# Excepciones de `npm audit`

Vulnerabilidades conocidas que **no se corrigen** porque el arreglo automático
rompe el producto. Cada una lleva justificación y **fecha de caducidad**: al
llegar esa fecha hay que volver a evaluarla, no renovarla por inercia.

Revisar cada trimestre. `npm audit --omit=dev --audit-level=high` debería fallar
en CI ante cualquier vulnerabilidad **que no esté en esta lista**.

| Paquete | Vía | Severidad | Caduca | Justificación |
|---|---|---|---|---|
| `pptxgenjs` | `image-size` — DoS por bucle infinito en los parsers ICNS/JXL/HEIF | Alta | **2026-11-13** | `npm audit fix --force` degrada a `pptxgenjs@1.1.5`, que **rompe el renderizador de la Hoja de Ruta** (la API de tablas y `addImage` no existe en esa versión). La exposición real es baja: la app **no procesa imágenes subidas por nadie** — las únicas que entran son `assets/logo.png` y `assets/smart.png`, fijas y versionadas en el repo. El parser vulnerable nunca ve un archivo de un tercero. |
| `image-size` | directa (dependencia de `pptxgenjs`) | Alta | **2026-11-13** | Misma razón: solo se alcanza a través de `pptxgenjs`. |
| `exceljs` | `uuid <11.1.1` — falta un bounds check en v3/v5/v6 cuando se pasa `buf` | Moderada | **2026-11-13** | `--force` degrada a `exceljs@3.4.0` y **rompe la Carta Gantt** (formato condicional, validación de datos y `calcProperties` no existen ahí). El bug solo aplica al llamar `uuid` con un buffer propio; `exceljs` no lo hace. |
| `uuid` | vía `exceljs` | Moderada | **2026-11-13** | Igual que el anterior. |

## Qué haría falta para cerrarlas

- **pptxgenjs / image-size**: esperar a que `pptxgenjs@4.x` actualice su
  dependencia. Alternativa: fijar `image-size` con un `overrides` en
  `package.json` si aparece una versión parcheada compatible.
- **exceljs / uuid**: `overrides` a `uuid@^11.1.1`. Verificado que `exceljs` no
  usa la firma vulnerable, así que el override debería ser seguro — hay que
  probarlo generando una Carta Gantt real antes de darlo por bueno.

## Historial

- **2026-08-13** — Creado tras el análisis de vulnerabilidades. `npm audit fix`
  bajó el backend de 7 a 4 hallazgos; estos 4 quedan documentados.
