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
- `JWT_SECRET`: mínimo 32 caracteres o la app no arranca (`src/config/env.validation.ts`). Genera uno con `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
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

## Despliegue e infraestructura (GCP)

Toda la infra para montar el proyecto en Google Cloud (región Santiago, por Ley
21.719) está como código en [`infra/`](infra/): `Dockerfile`, Terraform y el
runbook completo con arquitectura, pasos y **costos (3 versiones de precio)**.

👉 **Guía: [`infra/DEPLOY.md`](infra/DEPLOY.md)**

## Estructura del proyecto

```
src/
  modules/        lógica de negocio (empresas, clientes-suite, encuestas, preguntas, informes, marco-estrategico, claude, auth, usuarios, correos, solicitudes, reportes, eventos, catalogos)
  common/         guards, interceptors, filters y decorators compartidos
  config/         configuración de app y base de datos
  prisma/         schema.prisma + cliente de Prisma
  main.ts         punto de entrada
```

## Modelo de datos

El detalle de las tablas base (para qué sirve cada una, campos y relaciones) está en `Modelo_Datos_PPT_HR.docx`, en la carpeta compartida del proyecto.

## Scripts útiles

```bash
npm run start:dev   # desarrollo con watch
npm run build        # build de producción
npm run lint          # lint + fix
npm run test          # tests unitarios
npm run test:e2e      # smoke test del flujo de encuesta (ver abajo)
```

## Smoke test del flujo de encuesta

`test/encuestas.e2e-spec.ts` corre el flujo completo contra la base real de Aiven (crea empresa → inicia diagnóstico → valida tipo de respuesta → progreso → gates reales → finaliza y calcula puntaje) y limpia los datos que crea al final. `test/marco-estrategico.e2e-spec.ts` cubre guardar/leer el Marco Estratégico (1:1 con ClienteSuite, solo con login). `test/clientes-suite.e2e-spec.ts` cubre convertir una Empresa en ClienteSuite. Claude y Correos van mockeados (no gasta API real ni manda mail). Córrelos después de tocar cualquiera de esos módulos para confirmar que no se rompió nada.

## Empresa (CRUD)

`POST /empresas` es público (formulario de captación) y **crea también el diagnóstico inicial**, devolviéndolo en la misma respuesta (`{ ...empresa, diagnostico }`). Antes el formulario encadenaba un `POST /encuestas/iniciar?empresaId=N` que era público: cualquiera podía crear diagnósticos a nombre de empresas ajenas y dispararles el correo con el link de continuación. Como acá la empresa es la que se acaba de crear en la misma petición, no hay id que falsear, y la ruta ya está limitada a 5/min. El resto es solo ADMIN: `GET /empresas` (listado), `GET /empresas/:id` (detalle con diagnósticos/solicitudes/clienteSuite), `PATCH /empresas/:id` (actualización parcial) y `DELETE /empresas/:id`. El `DELETE` arrastra en transacción los diagnósticos de la empresa (con sus respuestas, resultados e informes) y sus solicitudes — pero **se bloquea con 400 si la empresa ya se convirtió en `ClienteSuite`** (un cliente que contrató no se borra por esta vía).

### Catálogos (sector / área de servicio / industria)

El formulario de empresa usa selects con opción **"Otro"** para sector, área de servicio e industria. Al crear la empresa, `CatalogosService.resolver()` (módulo `catalogos`) resuelve cada valor: si coincide (ignorando mayúsculas) con una opción fija conocida devuelve la canónica; si es un valor nuevo escrito en "Otro" lo **normaliza** (primera letra mayúscula, resto minúscula). El valor queda **solo en esa empresa** (lo ve el admin en su panel y la propia empresa), **no** se agrega a un catálogo compartido ni aparece como opción a otras. El `rubro` es texto libre. (No hay tabla ni endpoint público: las listas fijas viven en `catalogos.datos.ts`.)

## Empresa → ClienteSuite

`Empresa` es el lead (quien llena el formulario público); `ClienteSuite` es quien efectivamente contrató. `POST /clientes-suite { empresaId }` hace la conversión: copia razón social/RUT de la Empresa (contacto y correo se pueden pisar si cambiaron), y falla con 400 si esa empresa ya es ClienteSuite (relación 1:1, no se puede convertir dos veces). **Desde ago-2026 la conversión manda la invitación de cuenta en el mismo paso** (antes era un segundo botón que a veces nadie apretaba, y quedaba gente convertida que no podía entrar): llama a `usuarios.invitar()` y devuelve `invitacionEnviada` para que el panel avise. Es best-effort — si el correo está mal o ya lo usa otro usuario, la conversión igual queda hecha y la invitación se reenvía a mano. `GET /clientes-suite/:id` y `GET /clientes-suite/empresa/:empresaId` para consultarlo — este `id` es el que pide `/marco-estrategico/:clienteSuiteId`.

## Marco Estratégico

**Solo para un Cliente Suite con sesión** — todo el controller exige `JwtAuthGuard`. `GET/PUT /marco-estrategico/:clienteSuiteId` es un documento vivo 1:1 con `ClienteSuite`: el `PUT` crea la primera vez y actualiza después (nunca genera una fila nueva). Incluye `propósito`, `misión`, `visión`, `propuestaValor`, `foda`, `valores`, `objetivos`, `estrategias`, `iniciativas`, `kpis`, `seguimiento` y `puenteRrhh`. Lo consume la Suite del frontend (`/marco`): el cliente logueado carga/guarda por `clienteSuiteId` y los datos de empresa se prellenan read-only desde `GET /clientes-suite/:id` (el `empresa` que viaje en el `PUT` lo descarta el `whitelist`).

Se **retiró** el modo libre por token (`GET/PUT /marco-estrategico/libre/:token` + tabla `marco_libre`) y la **revisión de coherencia con IA** (`POST /marco-estrategico/revisar-ia`): el resumen del Marco muestra alertas de coherencia calculadas en el cliente.

## Usuarios

`POST /usuarios` crea usuarios (`ADMIN` o `EMPRESA`). Un `ADMIN` no puede tener `clienteSuiteId`; un `EMPRESA` lo requiere (queda ligado a su `ClienteSuite`) — ambos casos fallan con 400 si no se cumple. Rechaza correo duplicado. La contraseña se guarda hasheada (`bcrypt`) y la respuesta nunca incluye `passwordHash`. Login vía `POST /auth/login`.

**Contraseña fuerte:** el decorator compartido `@PasswordFuerte` (`src/common/validators/password-fuerte.decorator.ts`) exige mínimo 8 caracteres, una mayúscula, una minúscula y un número (sin símbolo). Se aplica en `CrearUsuarioDto`, `ActivarUsuarioDto` y `RestablecerPasswordDto` — las tres rutas por las que puede fijarse una contraseña. El equivalente en el frontend vive en `src/lib/password.ts` (mismo regex, para el checklist en vivo).

### Cuenta por invitación (A2, opción B — Ley 21.719)

El admin no crea contraseñas: invita, y el propio cliente define su clave. `Usuario.passwordHash` es opcional (nulo hasta activar) + `tokenActivacion`/`tokenActivacionExpira`.

- `POST /usuarios/invitar` (ADMIN) — recibe `{ clienteSuiteId }`. Crea el `Usuario` EMPRESA **sin contraseña**, con un token de un solo uso (7 días), tomando correo/nombre del `ClienteSuite`, y envía el correo con el link `/activar/:token`. Si la cuenta ya está activa, 400; si hay una invitación pendiente, renueva el token. Lo llama automáticamente `POST /clientes-suite`; en el panel queda como **"Reenviar invitación"**, visible solo mientras la cuenta siga pendiente (el token caduca a los 7 días y el correo puede rebotar).
- `GET /usuarios/activacion/:token` (público) — devuelve `{ nombre, correo }` para la pantalla de activación (404 si el token es inválido/expiró).
- `POST /usuarios/activar` (público) — `{ token, password }`: fija la contraseña e inutiliza el token.
- `POST /auth/login` rechaza con 401 una cuenta invitada pero **aún no activada** (sin `passwordHash`).

### Recuperar contraseña

Mismo mecanismo que la invitación (token de un solo uso por correo), pero con columnas propias — `Usuario.tokenReset`/`tokenResetExpira`, separadas de `tokenActivacion` para no mezclar la semántica de "alta de cuenta" con la de "olvidé mi contraseña" — y un vencimiento mucho más corto (1h en vez de 7 días).

- `POST /usuarios/recuperar` (público) — `{ correo }`. Si existe un `Usuario` con ese correo, genera el token y manda el correo con el link `/restablecer/:token`; **si no existe, responde igual `{ ok: true }` sin mandar nada** — no hay forma de distinguir desde afuera si un correo está registrado (evita enumeración de cuentas). Aplica tanto a cuentas EMPRESA como ADMIN.
- `GET /usuarios/reset/:token` (público) — devuelve `{ nombre, correo }` para la pantalla de restablecer (404 si el token es inválido/expiró).
- `POST /usuarios/restablecer` (público) — `{ token, password }`: fija la contraseña nueva e inutiliza el token.

## Preguntas: escalas, factuales y gates

El banco real tiene **194 preguntas** (extraídas de la última asignación de `DATA` en `diagnostico.html` — esa variable se define dos veces en el HTML y gana la última; una migración anterior había seedeado la primera, que está muerta/reemplazada).

- **Dos estilos de `ESCALA_1_5`** (`Pregunta.estiloEscala`): `UNO_A_CINCO` (slider clásico 1-5) y `SI_PARCIAL_NO` (3 botones: No=0, Parcial=3, Sí=5). Ambos guardan en la misma columna `valorEscala` — `SI_PARCIAL_NO` es simplemente ese mismo campo restringido a `{0,3,5}` (`EncuestasService.guardarRespuesta()` valida el set según el estilo). `esBrecha`/`esFortaleza` y el cálculo de `porcentaje` por dimensión no distinguen entre estilos, igual que en el Motor original.
- **11 preguntas FACTUAL** (no puntúan): perfil de RR.HH. (cargo que lidera, dotación, áreas existentes). Tienen `tipoFactual` (`BOOLEANO` / `SELECCION` / `NUMERICO`), `opciones` (solo selección) y `hrkey` (identificador corto).
- **61 gates reales**: una pregunta se muestra/oculta (`gateTipo = MOSTRAR_SI`/`OCULTAR_SI`) según si la respuesta de `preguntaCondicion` está en `gateValores`. `gate.q` en el JSON de origen indexa dentro de **toda la dimensión** (no por subárea) — verificado con las 61 gates reales. La mayoría son `MOSTRAR_SI` (preguntas ocultas por defecto hasta responder la pregunta "madre"), por lo que el total de preguntas *visibles* al arrancar un diagnóstico (137) es menor al total del banco (194). `GET /encuestas/:token/progreso` ya filtra por esto y `POST /encuestas/:token/respuestas` rechaza (400) responder una pregunta oculta. `finalizar` también **valida completitud**: si quedan preguntas *visibles* sin responder devuelve 400 con `{ faltan, porDimension }` (no cierra el diagnóstico a medias, defensa en profundidad además del candado del front).

## Configuración (UTM en vivo)

`ConfiguracionService` (módulo `configuracion`) reemplaza el `UTM_CLP` que antes estaba fijo en el código (`70588`, en `informes.datos.ts`): ahora consulta [mindicador.cl](https://mindicador.cl/api/utm) y cachea el valor en memoria por 12h (la UTM la fija el SII una vez al mes). Si la API externa no responde y no hay caché previa, usa un valor de referencia como último recurso para no dejar los cálculos en cero.

- **`GET /configuracion/utm`** — público (lo consumen la encuesta y resultados, páginas sin sesión, además del panel admin). Devuelve `{ utmClp, fuente, actualizadoEn }`.
- **`POST /configuracion/utm/refrescar`** — ADMIN, fuerza el refresco saltándose la caché. Lo usa el botón "Actualizar ahora" de `/configuracion` en el panel admin.
- `InformesService` y `ReportesService` ya no importan una constante: piden el valor a `ConfiguracionService.obtenerUtmClp()` en cada cálculo de exposición a multas.

## Correos

`CorreosService` nunca lanza si el envío falla (SMTP no configurado, credenciales inválidas, etc.) — registra un `WARN` y sigue. Es a propósito: un correo es un efecto secundario, no debería tumbar la creación de una empresa o el cálculo del puntaje de un diagnóstico.

- `avisoFormularioCompletado` — al administrador (`ADMIN_EMAIL`), cuando se registra una empresa nueva. Trae la ficha completa (razón social, RUT, contacto, correo, teléfono, tamaño, trabajadores, sector, rubro, fecha) en una tabla con el diseño de marca, y un botón a la ficha en el panel.
- `avisoLinkContinuacion` — al cliente, al iniciar un diagnóstico (`POST /encuestas/iniciar`). Es la única forma de retomar la encuesta si se pierde el token — no hay endpoint de "recuperar por RUT/correo".
- `avisoEncuestaCompletada` — al cliente, cuando termina el diagnóstico. Lleva el **Informe Ejecutivo en PDF adjunto** (si se pudo generar/renderizar) y un botón **"Ir a mis resultados"** (`FRONTEND_URL/resultados/:token`). Si el informe no está (ej. Claude sin saldo), el correo sale igual sin adjunto y con el texto de "llegará pronto".

`EncuestasService.finalizar()`: marca el diagnóstico `COMPLETADO`, estampa `completadoEn` (para medir el tiempo del diagnóstico), genera el Informe Ejecutivo (best-effort: si Claude falla, igual queda `COMPLETADO` con su puntaje) y manda el correo con el PDF adjunto. Estado del diagnóstico: nace **`INICIADO`** en `POST /encuestas/iniciar` y pasa a `COMPLETADO` al finalizar (`FORMULARIO` quedó en desuso).

El Informe Ejecutivo también se descarga desde la página de Resultados (sin login) vía **`GET /encuestas/:token/informe-ejecutivo`** (PDF), autorizado por el token del diagnóstico; el Ejecutivo es gratuito.

## Retención de datos (Ley 21.719)

`RetencionService` (módulo `retencion`) implementa `docs/retencion-datos.md` para los **leads sin `ClienteSuite`**: un cron diario (`@nestjs/schedule`, 4am) calcula el "último contacto" de cada empresa (lo más reciente entre su alta, sus diagnósticos y sus solicitudes) y, a partir de los 24 meses sin actividad, manda avisos a **30, 14, 7 y 1 día** antes del borrado (`Empresa.avisoBorrado30En/14En/7En/1En` evita duplicarlos) y luego **elimina en cascada** (informes → respuestas → resultados → diagnósticos → solicitudes → empresa, en una transacción) dejando un registro en `RegistroAuditoria`.

- **Apagado por defecto a propósito** (`RETENCION_BORRADO_AUTOMATICO`, `.env`): es un borrado permanente, así que no corre solo por desplegar el código. Se activa poniendo `"true"` cuando el equipo lo revise en producción.
- **Un cliente con `ClienteSuite` activo nunca entra acá** ("mientras dure el contrato" del doc de retención): el schema todavía no registra cuándo termina un contrato, así que ese caso queda fuera hasta que exista ese dato — no se auto-borra a ningún cliente pagado.
- `RegistroAuditoria` (5 años) no lo toca este job: sigue append-only por el `REVOKE` de la migración.

## Auth y permisos

`JwtAuthGuard` + `RolesGuard` (`@Roles('ADMIN')`) ya están aplicados. `/auth/login`, `/auth/mfa/verificar`, `/auth/refresh`, `POST /empresas`, `GET /preguntas` y las rutas `/encuestas/:token/*` quedan públicas (la encuesta usa el token de continuación como credencial, no JWT).

**La sesión viaja en cookies, no en el header** (F-02b, ago-2026). `POST /auth/login` responde:

- rol EMPRESA → `201` + cookies `ppthr_sesion` (15 min, HttpOnly), `ppthr_refresh` (7 días, HttpOnly) y `ppthr_csrf`; el cuerpo trae `{usuario, csrfToken}` y **nunca** el JWT.
- rol ADMIN → `200 {mfaRequerido:true}` y **ninguna cookie**: hay que canjear el código del correo en `POST /auth/mfa/verificar`.

`GET /auth/session` dice quién es el usuario (el frontend ya no puede leer el token) y `POST /auth/logout` revoca el refresh. Toda escritura necesita la cabecera `X-CSRF-Token`; `JwtStrategy` sigue aceptando `Authorization: Bearer` como alternativa, que es lo que usan los e2e.

**Excepción: `POST /encuestas/iniciar` exige sesión.** Es la única ruta de `/encuestas` con `JwtAuthGuard`: la usa "Mi diagnóstico" en la Suite y deduce la empresa del `clienteSuiteId` del JWT, sin recibir ningún id. El botón "Rehacer diagnóstico" de Resultados (que no tiene sesión) usa en cambio `POST /encuestas/:token/rehacer`, autorizado por el token de un diagnóstico anterior de esa misma empresa. `POST /clientes-suite`, `POST /usuarios` y generar informes son solo ADMIN. `GET/PUT /marco-estrategico/:clienteSuiteId` (todo el módulo exige login), `GET /clientes-suite/*` y `POST /informes/:id/descargar` son ADMIN o el usuario EMPRESA dueño del `clienteSuiteId` (si no coincide, 403). `descargar()` además revisa que Hoja de Ruta/Carta Gantt estén `ACTIVADO` antes de servirlas a un EMPRESA — desde ago-2026 nacen así, ver Informes.

### Rate limiting

`@nestjs/throttler` con `ThrottlerGuard` global (`APP_GUARD`), cuenta por IP (`req.ip`, respeta el `trust proxy` de `main.ts`):

- **Global:** 100 req/min.
- **`POST /auth/login`:** 10/min — fuerza bruta de contraseñas.
- **`POST /empresas`**, **`POST /solicitudes/publica`** y **`POST /usuarios/recuperar`:** 5/min — spam (endpoints públicos; el de recuperar contraseña dispara un correo a una dirección arbitraria).
- **Encuesta exenta (`@SkipThrottle`):** `GET /encuestas/:token`, `POST /encuestas/:token/respuestas` y `GET .../progreso`. Responder el diagnóstico son ~194 `POST` (uno por pregunta) en pocos minutos; con el límite global se cortaba a mitad con 429 y `finalizar` fallaba. Va protegido por el token del diagnóstico. `iniciar`/`finalizar` sí quedan bajo el límite global.

Al superar el límite responde **429 Too Many Requests**. Los límites por endpoint van con `@Throttle({ default: { ttl, limit } })`.

**Inyección SQL:** cubierta por Prisma, que parametriza todas las queries; no hay `$queryRaw`/`$executeRaw` en el código.

## Rendimiento (cache)

Para no ir a Aiven por datos estáticos/caros en cada request:

- **Preguntas** (las 194, estáticas): `PreguntasService` las cachea en memoria (`findAll`/`findByDimension`/`findById`). El flujo de encuesta (`guardarRespuesta` ~194 veces por diagnóstico, `progreso`, `finalizar`) las lee del cache en vez de la BD. Solo cambian al re-seedear, que reinicia el proceso y limpia el cache. Además `GET /preguntas` responde con `Cache-Control: public, max-age=3600` (cache del navegador).
- **Reportes** (`GET /reportes/resumen`): son ~22 queries de agregación (familias A–G + MRR); el resultado se cachea en memoria **60 s** (el panel no necesita datos al segundo).

## Solicitudes

`Solicitud` (Plan de Acción / Acompañamiento) tiene seguimiento de estado (`SOLICITADO` → `CONFIRMADO` → `PAGADO`).

- **`POST /solicitudes/publica` — PÚBLICO (A1).** El cliente lo dispara desde Resultados o "Mis Informes": manda `{ token, tipoServicio }`; el **token del diagnóstico** hace de credencial (resuelve la empresa) y el **monto lo fija el sistema** por servicio (`PLAN_ACCION` = 0,5 UF, `ACOMPANAMIENTO` = 4 UF), nunca el cliente. Deja la solicitud en `SOLICITADO` y **avisa al admin por correo** (best-effort). Rate-limit 5/min. Va en un controller aparte para no heredar los guards de admin.
- `POST /solicitudes` (ADMIN) — alta manual (`empresaId`, `tipoServicio`, `montoUf`).
- `PATCH /solicitudes/:id/estado` (ADMIN) — avanza el estado.
- `GET /solicitudes/:id` y `GET /solicitudes/empresa/:empresaId` (ADMIN).

`InformeGenerado.solicitudId` existe en el schema para eventualmente ligar una Hoja de Ruta/Carta Gantt activada a la solicitud que la pagó, pero esa conexión todavía no está implementada.

## Reportes (panel interno) y eventos de uso

`GET /reportes/resumen` (**solo ADMIN**) devuelve indicadores **agregados y anonimizados** (SEG-04 / Ley 21.719 — nunca una empresa identificable) para el panel del administrador. Cubre las familias del doc `Reportes_Internos_Indicadores_Administrador`: **A** Cartera, **B** Madurez, **C** Brechas frecuentes, **D** Benchmarking (percentiles por dimensión), **E** Cumplimiento legal, **F** Conversión + MRR/ARR y **G** Uso (tiempo promedio del diagnóstico — **solo diagnósticos terminados**, mostrado en el front en formato legible min/h/días —, **abandono por dimensión** y **aperturas por módulo** de la Suite). El resumen se cachea 60s en memoria (son ~17 queries a Aiven).

`POST /eventos { modulo }` (módulo `eventos`, requiere sesión) registra la apertura de un módulo de la Suite en la tabla `EventoUso` para alimentar el uso (G). El frontend lo dispara con un componente `RegistrarUso` en las páginas `portada`, `dimension`, `marco`, `mi-diagnostico` y `mis-informes`.

## Informes: render real

**Generar es la entrega completa (ago-2026).** `POST /informes/diagnostico/:id/:tipo` crea el informe ya en estado `ACTIVADO` y, si es Hoja de Ruta o Carta Gantt, **se lo manda por correo a la empresa con el archivo adjunto** en el mismo paso (best-effort: si falla el SMTP se registra y el informe queda igual, para no perder una generación que cuesta ~1 min de Claude). El Ejecutivo no se manda: el cliente lo descarga desde sus resultados. **Ya no existe el paso "Activar"** — antes los de pago nacían `GENERADO` y un segundo botón los liberaba, y quedaban informes generados que el cliente nunca recibía. `activar()` sigue existiendo para casos puntuales, pero no reenvía el correo (duplicaría el adjunto) y el panel ya no lo expone. Los informes viejos que quedaron en `GENERADO` se corrigen con `src/scripts/activar-informes-generados.ts`.

`POST /informes/:id/descargar` arma el archivo real al momento de la descarga (no se almacena) según `informe.tipo`. **La IA se llama solo al _generar_ (`POST /informes/diagnostico/:id/:tipo`), que guarda el JSON en `contenidoJson`; descargar re-renderiza ese JSON y no gasta API.** El cliente EMPRESA puede **auto-generar su propio Ejecutivo** si aún no existe (`POST /informes/ejecutivo/:diagnosticoId`, valida propiedad + diagnóstico COMPLETADO). Los prompts (`claude.prompts.ts`) instruyen **no usar guiones largos "—"/"–"** para que la narrativa salga limpia. Los 3 son réplica fiel de los entregables reales de Patricio (v2):
- **EJECUTIVO** → PDF (`pdfkit`): portada, índice y 9 secciones (intro + tabla con nº de criterios + mercado, método 6R, diagnóstico en una página con semáforo y cifras $, fortalezas con 3 tarjetas, plan de acción por prioridad, estructura RR.HH. con organigrama **+ tabla condicional "Punto de atención · SST (DS 44)"** si hay brechas de seguridad y salud, hoja de ruta con color por fase + contexto de mercado, conclusión con "Pasos a seguir" y caja "¿Cómo avanzamos?", quiénes somos con **foto + trayectoria + formación del fundador**). Las imágenes viven en `src/modules/informes/assets/` (copiadas a `dist` por `nest-cli.json`).
- **HOJA_RUTA** → PPTX (`pptxgenjs`), con el **diseño que aprobó Patricio** (`Hoja_de_Ruta_Haulmer_v1`, hecho a mano sobre una salida de la app): portada blanca con el logotipo, **método RADAR** ("dónde estamos" con la píldora ESTÁS AQUÍ), **mapa de calor** (8 dimensiones por bucket de %, determinista, con el porcentaje sobre el nombre), explicación SMART como imagen + tira con el ejemplo real de la empresa, vista macro por etapas, **tabla SMART prioritaria que se pagina sola** cuando no cabe (repite el encabezado, no parte un grupo y numera las páginas de corrido), tabla de los tres entregables —con el bloque de cierre adaptado al nivel de madurez, no fijo en "empresa de excelencia"— y cierre con frases resaltadas. **El número de láminas varía** según cuántas acciones genere Claude. `logo.png` y `smart.png` viven en `assets/`.
- **GANTT** → XLSX (`exceljs`), **2 hojas** como el entregable: "Cuadro de Mando" (KPIs en cajas con fórmulas cruzadas: avance global, listas, en curso, pendientes, atrasadas, total; avance por fase con **barras de datos**; aviso rojo solo si hay atrasadas; y un **gráfico de barras nativo** — ExcelJS no tiene API de gráficos, así que el XML se inyecta sobre el `.xlsx` ya generado en `inyectarGrafico()`. El libro se marca con `fullCalcOnLoad`: sin eso, "Total tareas" cuenta la columna A, que el cliente nunca edita, y Excel se quedaba mostrando el valor cacheado) y "Carta Gantt" (# · Acción·paso a paso · Responsable · Inicio · Días · Fin · Estado con validación+formato condicional · % Avance · cronograma S1–S13 + buckets Mes 4-6/7-12/Año 2). El cliente actualiza Estado/%Avance y el tablero recalcula.

`GET /informes/diagnostico/:diagnosticoId` lista la metadata de los informes de un diagnóstico (tipo, estado, fecha — sin el `contenidoJson` pesado ni el binario). Un usuario EMPRESA solo ve los de su propio ClienteSuite.

La lógica de armado vive en `renderers/` (`informes.renderers.ts` es solo un barrel que reexporta): `shared.ts` (colores de marca, `EmpresaContexto`, `assetPath`, contacto), `ejecutivo.ts` (PDF), `hoja-ruta.ts` (PPTX) y `gantt.ts` (XLSX), uno por entregable. El Informe Ejecutivo combina tres fuentes: **datos deterministas** (`informes.datos.ts`: semáforo con % desde `DimensionResultado`, nivel HRBP, cifras de multas/rotación con las fórmulas del Motor, dotación RR.HH. recomendada — nunca de la IA), **texto fijo** (método 6R, organigrama, quiénes somos) y **narrativa de la IA** (`PROMPT_INFORME_EJECUTIVO`: `laEmpresa`, `mercado`, `queSignifica`, `planAccion`, `fortalezas`, `conclusion`). Estructura basada en los 3 entregables reales de referencia (`Informes entregables diagnostico/*.docx|pptx|xlsx`, no versionados en el repo).

Nota de testing: `pptxgenjs` usa `import('node:fs')` internamente, que el transform de `ts-jest` no soporta sin `--experimental-vm-modules` — `test/informes.e2e-spec.ts` mockea `pptxgenjs` para probar el flujo HTTP (status/estado/content-type); la generación real se verificó aparte con `ts-node` fuera de Jest.

## Pendiente conocido

- ✅ **Correo a producción:** `ADMIN_EMAIL`/`SMTP_*` ya apuntan a `contacto@ppthr.cl` (`mail.ppthr.cl`, webmail cPanel del hosting hplus.cl, no Google Workspace) en el `.env` local. Ojo: si el Motor anterior (diagnostico.html) le sigue mandando avisos al mismo buzón en paralelo, van a llegar duplicados con formato distinto hasta que se apague uno de los dos. `CorreosService` degrada sin romper si falta config.
- ✅ **`JWT_SECRET` real** — ya está puesto en el `.env` local (string aleatorio de 64 caracteres, no `changeme`).
- ✅ **Retención (Ley 21.719):** implementada (`RetencionService`, ver sección arriba) pero **apagada por defecto** (`RETENCION_BORRADO_AUTOMATICO=false`) hasta que el equipo la revise en producción.
- ✅ **`CLAUDE_API_KEY`** — la key en `.env` ya es real y está funcionando (verificado generando un Informe Ejecutivo real de punta a punta). Los demos de `informes-demo/` de todas formas se **regeneran reusando el `contenidoJson` ya guardado en la BD** (contenido real de Claude) + los renderers actuales, sin llamar a la API cada vez.
- **Revisión de Patricio** — falta que revise y dé el visto bueno antes de pasar a la fase de producción. Ya tiene una URL real para probar (ver abajo).
- ✅ **Infra a Chile — desplegada (2026-08-07).** `terraform apply` corrió completo (Cloud SQL + Cloud Run backend/frontend + secretos) en `ppt-hr-mvp`/`southamerica-west1`, la BD se migró desde Aiven (194 preguntas + los 2 admins, sin datos de prueba) y las imágenes reales quedaron desplegadas. Verificado end-to-end (arranque limpio, `GET /preguntas` real, `POST /empresas` con escritura real, borrada después). Backups los hace Google automático (Cloud SQL). **URL para Patricio: `https://ppthr-frontend-trdawiuf7q-tl.a.run.app`** (también sirve `https://ppthr-frontend-489628653214.southamerica-west1.run.app` — Cloud Run expone el mismo servicio bajo dos formatos de URL; `CORS_ORIGIN` acepta ambas, ver `infra/terraform/main.tf`). Dominios propios (`app.ppthr.cl`) quedan fuera de alcance por ahora (ya está ocupado por otra app). `infra/redeploy.sh` sube todo de una: infra, **migraciones de la BD** (levanta el Auth Proxy y corre `migrate deploy`) e imágenes, en ese orden — las migraciones van antes para que el código nuevo no llegue a un schema viejo. Detalle completo en `infra/DEPLOY.md` y `~/.claude/plans/gentle-gathering-dusk.md`.
- ✅ **Sesión en cookie httpOnly** (ago-2026, F-02b): el JWT ya no vive en `localStorage`. Va en una cookie `HttpOnly` de 15 min, con refresh rotativo de 7 días guardado hasheado en BD (con detección de reuso) y protección CSRF. El frontend pregunta quién es con `GET /auth/session` en vez de decodificar el token. Ver `docs/sesion-f02b.md` — sobre todo por qué el «double submit cookie» clásico no sirve acá.
- ✅ **Rol de BD restringido** (ago-2026, H-03): la app corre como `ppthr_app_rt`, que **no puede alterar ni borrar `registro_auditoria`** ni tocar el esquema. Las migraciones siguen usando el rol dueño desde `redeploy.sh`. Ojo: por eso la purga automática de auditoría ya no funciona — ver `docs/retencion-datos.md`.
- ✅ **MFA para ADMIN** (ago-2026): el login de una cuenta de administración manda un código de 6 dígitos al correo y no abre sesión hasta verificarlo. Las cuentas EMPRESA entran de una vez.
- **Guard SSR con `middleware.ts`** (frontend): ahora que la sesión es una cookie, un middleware podría decidir en el servidor y evitar el "Verificando sesión…" del primer render. No es seguridad —esa la hace el backend en cada request— sino experiencia.
- ✅ **Reportes-G** (uso por módulo, abandono por dimensión): implementado. El uso se registra vía `EventoUso` (módulo `eventos`, `POST /eventos` desde las páginas de la Suite) y el abandono se calcula sobre los diagnósticos `INICIADO` según la última pregunta respondida.
- ✅ **Drift en el historial de migraciones:** resuelto (2026-08-01). Varios `db push` anteriores (retiro de "Marco libre", `completadoEn`, cuenta por invitación, `EventoUso`, avisos de retención) nunca generaron migración — `prisma migrate dev` lo detectaba como drift y pedía resetear la base completa. Se reconstruyó el SQL real de esos cambios en dos migraciones (`20260801220000_reconcilia_historial_migraciones`, `20260801220100_avisos_borrado_retencion`) y se marcaron `applied` con `prisma migrate resolve` (sin ejecutarlas, ya estaban en Aiven). Verificado: `prisma migrate dev` vuelve a decir "Already in sync". De ahora en adelante usar `prisma migrate dev` para cambios de schema (no `db push`), para no volver a acumular drift.
- ✅ **Cumplimiento Legal — "Parcial" y "No aplica" ahora son distintos (pedido de Patricio, 10-ago-2026).** Antes eran lo mismo: "Parcial" era solo la etiqueta del valor `NA`, que se excluía del % y de la multa. Ahora:
  - **`PARCIAL`** (valor nuevo del enum) → la obligación **sí** le aplica a la empresa y está a medias: **suma multa y cuenta como brecha, igual que `NO_CUMPLE`**.
  - **`NA`** ("No aplica") → la obligación no le aplica (no subcontrata, no tiene teletrabajo, no llega al mínimo de trabajadores): **no penaliza y suma como cumple** en el % de la dimensión. No aparece como fortaleza, porque no es un mérito.
  - Qué pregunta muestra cuál lo define la propia pregunta con **`Pregunta.permiteNoAplica`** (no una lista de textos en el frontend): hoy son **12** las que llevan "No aplica" (tamaño de empresa, trabajadoras, teletrabajo, subcontratación, remuneración variable, Ley de Inclusión).
  - La pregunta 56 ("Procedimiento de reclamo de igualdad salarial", Ley 20.348) va en el gate de la 19 (RIOHS), junto a las 20-23.
  - Ojo: un gate `OCULTAR_SI` se dispara con `no_cumple`, **no** con `parcial` — con "Parcial" la pregunta dependiente sigue visible y se responde aparte (por eso no hay multa implícita que sumar en ese caso).
