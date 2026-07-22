# PPT HR Solutions — Backend

API en NestJS + Prisma + PostgreSQL para el Diagnóstico de Madurez con IA y el Marco Estratégico.

## Requisitos

- Node.js 22+
- npm
- El `DATABASE_URL` real (pídeselo a Nico, **no está en el repo**)

## 1. Clonar e instalar dependencias

```bash
git clone https://github.com/Nicolas-Nav/ppthr-backend.git
cd ppthr-backend
npm install
```

## 2. Configurar variables de entorno

Copia el archivo de ejemplo y complétalo:

```bash
cp .env.example .env
```

Rellena `.env` con:
- `DATABASE_URL`: la cadena de conexión a la base de datos de Aiven (te la paso aparte, es la misma para todo el equipo — es compartida, no crees una base nueva).
- `JWT_SECRET`: cualquier string para desarrollo local.
- `CLAUDE_API_KEY`, `SMTP_*`: pídemelos cuando los necesites. **Si faltan, la app igual funciona** — los correos y la generación de informes con IA fallan en silencio con un `WARN` en el log, no tumban la petición (ver sección de correos abajo).
- `FRONTEND_URL`: para armar el link de continuación de la encuesta (`{FRONTEND_URL}/encuesta/{token}`). En local déjalo como está.
- `ADMIN_EMAIL`: a quién avisar cuando se registra una empresa nueva. Opcional — si queda vacío, simplemente no se manda ese aviso.

## 3. Generar el cliente de Prisma

La base de datos y sus tablas **ya existen** en Aiven (compartida con el equipo), así que **no corras `prisma migrate dev`** — eso crearía una migración nueva innecesaria. Solo genera el cliente:

```bash
npx prisma generate --schema=src/prisma/schema.prisma
```

Si en algún momento alguien agrega una migración nueva al repo (carpeta `src/prisma/migrations/`), aplícala con:

```bash
npx prisma migrate deploy --schema=src/prisma/schema.prisma
```

**Después de correr `migrate deploy` o `generate`, si tu editor te marca errores de tipos en propiedades que sabes que sí existen en el schema** (ej. "Property 'x' does not exist on type..."), es el TS Server de VS Code con caché vieja — por defecto VS Code no vigila cambios dentro de `node_modules`, que es donde Prisma escribe los tipos nuevos. El repo ya trae `.vscode/settings.json` con la excepción para que esto se actualice solo; si igual pasa, `Ctrl+Shift+P` → "TypeScript: Restart TS Server".

## 4. Levantar el servidor

```bash
npm run start:dev
```

Queda escuchando en `http://localhost:3001` (ver `PORT` en `.env`).

## Estructura del proyecto

```
src/
  modules/        lógica de negocio (empresas, clientes-suite, encuestas, preguntas, informes, marco-estrategico, claude, auth, usuarios, correos)
  common/         guards, interceptors, filters y decorators compartidos
  config/         configuración de app y base de datos
  prisma/         schema.prisma + cliente de Prisma
  main.ts         punto de entrada
```

## Modelo de datos

El detalle de las tablas base (para qué sirve cada una, campos y relaciones) está en `Modelo_Datos_PPT_HR.docx`, en la carpeta compartida del proyecto. Además del modelo original se agregó `marco_libre` (borrador libre del Marco Estratégico por token, ver más abajo).

## Scripts útiles

```bash
npm run start:dev   # desarrollo con watch
npm run build        # build de producción
npm run lint          # lint + fix
npm run test          # tests unitarios
npm run test:e2e      # smoke test del flujo de encuesta (ver abajo)
```

## Smoke test del flujo de encuesta

`test/encuestas.e2e-spec.ts` corre el flujo completo contra la base real de Aiven (crea empresa → inicia diagnóstico → valida tipo de respuesta → progreso → gates reales → finaliza y calcula puntaje) y limpia los datos que crea al final. `test/marco-estrategico.e2e-spec.ts` cubre guardar/leer el Marco Estratégico (1:1 con ClienteSuite) y la revisión de coherencia con IA. `test/clientes-suite.e2e-spec.ts` cubre convertir una Empresa en ClienteSuite. Claude y Correos van mockeados (no gasta API real ni manda mail). Córrelos después de tocar cualquiera de esos módulos para confirmar que no se rompió nada.

## Empresa (CRUD)

`POST /empresas` es público (formulario de captación). El resto es solo ADMIN: `GET /empresas` (listado), `GET /empresas/:id` (detalle con diagnósticos/solicitudes/clienteSuite), `PATCH /empresas/:id` (actualización parcial) y `DELETE /empresas/:id`. El `DELETE` arrastra en transacción los diagnósticos de la empresa (con sus respuestas, resultados e informes) y sus solicitudes — pero **se bloquea con 400 si la empresa ya se convirtió en `ClienteSuite`** (un cliente que contrató no se borra por esta vía).

## Empresa → ClienteSuite

`Empresa` es el lead (quien llena el formulario público); `ClienteSuite` es quien efectivamente contrató. `POST /clientes-suite { empresaId }` hace la conversión: copia razón social/RUT de la Empresa (contacto y correo se pueden pisar si cambiaron), y falla con 400 si esa empresa ya es ClienteSuite (relación 1:1, no se puede convertir dos veces). `GET /clientes-suite/:id` y `GET /clientes-suite/empresa/:empresaId` para consultarlo — este `id` es el que pide `/marco-estrategico/:clienteSuiteId`.

## Marco Estratégico

Dos formas de guardarlo:

- **Por ClienteSuite (con login):** `GET/PUT /marco-estrategico/:clienteSuiteId` — documento vivo 1:1 con `ClienteSuite`, el `PUT` crea la primera vez y actualiza después (nunca genera una fila nueva). Incluye `propósito`, `misión`, `visión`, `propuestaValor`, `foda`, `valores`, `objetivos`, `estrategias`, `iniciativas`, `kpis`, `seguimiento` y `puenteRrhh`. **Ya lo consume la Suite del frontend** (`/marco` embebido): el cliente logueado carga/guarda su marco por `clienteSuiteId` y los datos de empresa se prellenan read-only desde `GET /clientes-suite/:id` (el `empresa` que viaje en el `PUT` lo descarta el `whitelist`).
- **Borrador libre (sin login), por token:** `GET/PUT /marco-estrategico/libre/:token` — respaldan la página **pública** `/marco-estrategico` del frontend. Cada navegador guarda su marco como un blob JSON en la tabla `marco_libre`, identificado por un `token` (UUID en localStorage).

`POST /marco-estrategico/revisar-ia` — **público**, recibe el borrador (no necesita estar guardado) y devuelve `{ review: string }` con una lectura de coherencia entre misión/visión/objetivos/KPIs, igual al contrato que ya espera `Marco-estrategico_v10.html` (`AI_ENDPOINT`). Degrada sin romper si Claude no está disponible (mismo criterio que `finalizar()`).

## Usuarios

`POST /usuarios` crea usuarios (`ADMIN` o `EMPRESA`). Un `ADMIN` no puede tener `clienteSuiteId`; un `EMPRESA` lo requiere (queda ligado a su `ClienteSuite`) — ambos casos fallan con 400 si no se cumple. Rechaza correo duplicado. La contraseña se guarda hasheada (`bcrypt`) y la respuesta nunca incluye `passwordHash`. Login vía `POST /auth/login`.

## Preguntas: escalas, factuales y gates

El banco real tiene **194 preguntas** (extraídas de la última asignación de `DATA` en `diagnostico.html` — esa variable se define dos veces en el HTML y gana la última; una migración anterior había seedeado la primera, que está muerta/reemplazada).

- **Dos estilos de `ESCALA_1_5`** (`Pregunta.estiloEscala`): `UNO_A_CINCO` (slider clásico 1-5) y `SI_PARCIAL_NO` (3 botones: No=0, Parcial=3, Sí=5). Ambos guardan en la misma columna `valorEscala` — `SI_PARCIAL_NO` es simplemente ese mismo campo restringido a `{0,3,5}` (`EncuestasService.guardarRespuesta()` valida el set según el estilo). `esBrecha`/`esFortaleza` y el cálculo de `porcentaje` por dimensión no distinguen entre estilos, igual que en el Motor original.
- **11 preguntas FACTUAL** (no puntúan): perfil de RR.HH. (cargo que lidera, dotación, áreas existentes). Tienen `tipoFactual` (`BOOLEANO` / `SELECCION` / `NUMERICO`), `opciones` (solo selección) y `hrkey` (identificador corto).
- **61 gates reales**: una pregunta se muestra/oculta (`gateTipo = MOSTRAR_SI`/`OCULTAR_SI`) según si la respuesta de `preguntaCondicion` está en `gateValores`. `gate.q` en el JSON de origen indexa dentro de **toda la dimensión** (no por subárea) — verificado con las 61 gates reales. La mayoría son `MOSTRAR_SI` (preguntas ocultas por defecto hasta responder la pregunta "madre"), por lo que el total de preguntas *visibles* al arrancar un diagnóstico (137) es menor al total del banco (194). `GET /encuestas/:token/progreso` ya filtra por esto y `POST /encuestas/:token/respuestas` rechaza (400) responder una pregunta oculta. `finalizar` también **valida completitud**: si quedan preguntas *visibles* sin responder devuelve 400 con `{ faltan, porDimension }` (no cierra el diagnóstico a medias, defensa en profundidad además del candado del front).

## Correos

`CorreosService` nunca lanza si el envío falla (SMTP no configurado, credenciales inválidas, etc.) — registra un `WARN` y sigue. Es a propósito: un correo es un efecto secundario, no debería tumbar la creación de una empresa o el cálculo del puntaje de un diagnóstico.

- `avisoFormularioCompletado` — al administrador (`ADMIN_EMAIL`), cuando se registra una empresa nueva.
- `avisoLinkContinuacion` — al cliente, al iniciar un diagnóstico (`POST /encuestas/iniciar`). Es la única forma de retomar la encuesta si se pierde el token — no hay endpoint de "recuperar por RUT/correo".
- `avisoEncuestaCompletada` — al cliente, cuando termina el diagnóstico.

`EncuestasService.finalizar()` tiene el mismo criterio con la generación del Informe Ejecutivo: si Claude falla (ej. sin `CLAUDE_API_KEY` real todavía), el diagnóstico igual queda `COMPLETADO` con su puntaje — el informe se puede generar después desde `/informes`.

## Auth y permisos

`JwtAuthGuard` + `RolesGuard` (`@Roles('ADMIN')`) ya están aplicados. `/auth/login`, `POST /empresas`, `GET /preguntas` y todo `/encuestas/*` quedan públicos (la encuesta usa el token de continuación como credencial, no JWT). `POST /clientes-suite`, `POST /usuarios` y las acciones internas de `/informes` (generar/activar) son solo ADMIN. `GET/PUT /marco-estrategico/:clienteSuiteId`, `GET /clientes-suite/*` y `POST /informes/:id/descargar` son ADMIN o el usuario EMPRESA dueño del `clienteSuiteId` (si no coincide, 403). En cambio `GET/PUT /marco-estrategico/libre/:token` y `POST /marco-estrategico/revisar-ia` son **públicos** (respaldan la página libre del Marco). `descargar()` además revisa que Hoja de Ruta/Carta Gantt estén `ACTIVADO` (pagas) antes de servirlas a un EMPRESA.

### Rate limiting

`@nestjs/throttler` con `ThrottlerGuard` global (`APP_GUARD`), cuenta por IP (`req.ip`, respeta el `trust proxy` de `main.ts`):

- **Global:** 100 req/min — holgado a propósito para la encuesta, que hace muchos `POST` de respuestas.
- **`POST /auth/login`:** 10/min — fuerza bruta de contraseñas.
- **`POST /marco-estrategico/revisar-ia`:** 5/min — cada llamada consume API de IA (costo).
- **`POST /empresas`:** 5/min — spam de empresas basura (endpoint público de captación).

Al superar el límite responde **429 Too Many Requests**. Los límites por endpoint van con `@Throttle({ default: { ttl, limit } })`.

**Inyección SQL:** cubierta por Prisma, que parametriza todas las queries; no hay `$queryRaw`/`$executeRaw` en el código.

## Solicitudes

`Solicitud` (Plan de Acción / Acompañamiento) hoy se dispara por WhatsApp (ver botones del Motor), no por un formulario — el admin la registra a mano y le hace seguimiento de estado (`SOLICITADO` → `CONFIRMADO` → `PAGADO`). Todas las rutas son solo ADMIN:

- `POST /solicitudes` — crea la solicitud (`empresaId`, `tipoServicio`, `montoUf`), arranca en `SOLICITADO`.
- `PATCH /solicitudes/:id/estado` — avanza el estado.
- `GET /solicitudes/:id` — trae la solicitud con sus `informes` asociados.
- `GET /solicitudes/empresa/:empresaId` — lista las solicitudes de una empresa, más recientes primero.

`InformeGenerado.solicitudId` existe en el schema para eventualmente ligar una Hoja de Ruta/Carta Gantt activada a la solicitud que la pagó, pero esa conexión todavía no está implementada.

## Informes: render real

`POST /informes/:id/descargar` arma el archivo real al momento de la descarga (no se almacena) según `informe.tipo`:
- **EJECUTIVO** → PDF (`pdfkit`), réplica fiel del entregable real: portada, índice ("Contenido") y 9 secciones (intro + tabla de datos + mercado, método 6R, diagnóstico en una página con semáforo y cifras $, fortalezas con tarjetas, plan de acción por prioridad, estructura RR.HH. con organigrama, hoja de ruta, conclusión, quiénes somos). Footer en cada página.
- **HOJA_RUTA** → PPTX (`pptxgenjs`), 6 slides (portada, punto de partida, 3 etapas, cierre), del JSON de `PROMPT_HOJA_RUTA`.
- **GANTT** → XLSX (`exceljs`), una fila por tarea con color por prioridad, del JSON de `PROMPT_CARTA_GANTT`.

`GET /informes/diagnostico/:diagnosticoId` lista la metadata de los informes de un diagnóstico (tipo, estado, fecha — sin el `contenidoJson` pesado ni el binario). Un usuario EMPRESA solo ve los de su propio ClienteSuite.

La lógica de armado vive en `informes.renderers.ts` (separado del service). El Informe Ejecutivo combina tres fuentes: **datos deterministas** (`informes.datos.ts`: semáforo con % desde `DimensionResultado`, nivel HRBP, cifras de multas/rotación con las fórmulas del Motor, dotación RR.HH. recomendada — nunca de la IA), **texto fijo** (método 6R, organigrama, quiénes somos) y **narrativa de la IA** (`PROMPT_INFORME_EJECUTIVO`: `laEmpresa`, `mercado`, `queSignifica`, `planAccion`, `fortalezas`, `conclusion`). Estructura basada en los 3 entregables reales de referencia (`Informes entregables diagnostico/*.docx|pptx|xlsx`, no versionados en el repo).

Nota de testing: `pptxgenjs` usa `import('node:fs')` internamente, que el transform de `ts-jest` no soporta sin `--experimental-vm-modules` — `test/informes.e2e-spec.ts` mockea `pptxgenjs` para probar el flujo HTTP (status/estado/content-type); la generación real se verificó aparte con `ts-node` fuera de Jest.

## Pendiente conocido

- Panel de reportes internos agregados del administrador (`Reportes_Internos_Indicadores_Administrador.docx`) — data anonimizada de toda la cartera (madurez agregada, brechas frecuentes, benchmarking, conversión). Es el módulo grande que queda de P3.
- SMTP configurado con **Gmail** (App Password) y probado — los 3 correos salen con plantilla HTML de marca (`multipart` html + text). Falta para producción: remitente propio `@ppthr.cl` (Google Workspace) y `JWT_SECRET` real (hoy `changeme`). `CorreosService` igual degrada sin romper si no hay config.
- `CLAUDE_API_KEY` con saldo — el flujo de informes con IA funciona, pero la cuenta Anthropic está en $0 (externo, no bloquea código).
- **Migrar el borrador libre del Marco** (`marco_libre`, por token) al `MarcoEstrategico` del cliente cuando el lead se convierta en `ClienteSuite`. Nota: el cliente logueado ya trabaja sobre su `MarcoEstrategico` real (la Suite consume `/marco-estrategico/:clienteSuiteId`); lo que falta es traspasar un borrador hecho **antes** de tener cuenta.
- Endpoint **público** para crear `Solicitud` desde los botones "Solicitar plan" de resultados (hoy `/solicitudes` es solo ADMIN).
