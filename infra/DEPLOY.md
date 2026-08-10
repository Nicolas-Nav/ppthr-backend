# Infraestructura PPT HR en Google Cloud (región Santiago)

Todo lo necesario para montar el proyecto en GCP: arquitectura, costos y pasos.
La región es **`southamerica-west1` (Santiago, Chile)** por residencia de datos
(Ley 21.719), tal como definió Patricio.

> ⚠️ Yo (Claude) **no puedo aprovisionar la nube por ti**: crear la cuenta,
> activar facturación y correr `terraform apply` requieren tu cuenta GCP y tu
> tarjeta. Este directorio deja **todo listo como código**; tú ejecutas los
> pasos de abajo.

---

## 1. Arquitectura

```
                 Internet (navegador del cliente)
                            │
            ┌───────────────┴────────────────┐
            ▼                                 ▼
   app.ppthr.cl (HTTPS)              api.ppthr.cl (HTTPS)
   Cloud Run: frontend              Cloud Run: backend
   (Next.js 16 standalone)          (NestJS 11)
                                            │  IP privada (Direct VPC egress)
                                            ▼
                                  PostgreSQL en VM e2-micro
                                  (Santiago, VPC privada)   ← versión 1 (activa)
                                  · alternativa: Cloud SQL  ← versiones 2/3
   Secret Manager  ──► DATABASE_URL, JWT_SECRET, CLAUDE_API_KEY, SMTP_PASS
   Artifact Registry ──► imágenes Docker de ambos servicios
   Google Workspace ──► correo contacto@ppthr.cl (envío SMTP)
```

- **Cloud Run** (serverless, escala a cero): sin servidores que mantener, pagas
  por uso. Ideal para el tráfico de un MVP.
- **Cloud SQL**: Postgres gestionado en Chile. Reemplaza a Aiven.
- **Secret Manager**: los secretos no viven en el código ni en variables planas.
- **Artifact Registry**: registro de las imágenes Docker.

---

## 2. Requisitos previos (una vez)

1. Cuenta Google + **proyecto GCP** con **facturación activa**
   (cuentas nuevas traen **US$300 de crédito por 90 días** → los primeros meses
   salen gratis).
2. Instalar `gcloud`, `terraform` (>= 1.6) y `docker`.
3. `gcloud auth login` y `gcloud auth application-default login`.
4. Comprar el dominio **ppthr.cl** en NIC Chile (si aún no está).

---

## 3. Aprovisionar la infra (Terraform)

```bash
cd ppthr-backend/infra/terraform
cp terraform.tfvars.example terraform.tfvars   # y rellena los valores reales
terraform init
terraform apply                                 # crea SQL, Secretos, Cloud Run, IAM…
```

Al terminar, `terraform output` te da las URLs `*.run.app`, el
`sql_connection_name` y la ruta de Artifact Registry.

> El primer `apply` levanta Cloud Run con una imagen "hello" de placeholder;
> las imágenes reales las publica el paso 5.

---

## 4. Cargar/migrar la base de datos

**Versión 1 (VM e2-micro, la activa).** La VM crea la BD y el usuario en su
*startup script*. Para acceder desde tu equipo, abre un túnel SSH por IAP a la
VM (Postgres solo escucha en la VPC):

```bash
# Túnel local:5432 → VM:5432 (por Identity-Aware Proxy, sin IP pública)
gcloud compute start-iap-tunnel ppthr-pg 5432 \
  --local-host-port=localhost:5432 --zone=southamerica-west1-a

# En otra terminal, desde ppthr-backend con DATABASE_URL a localhost:5432:
npx prisma db push
npx prisma db seed     # carga las 194 preguntas
# …o restaura un dump de Aiven:
pg_restore -d "postgresql://ppthr_app:PASS@localhost:5432/ppthr" ppthr.dump
```

**Versiones 2/3 (Cloud SQL).** Igual, pero el túnel es el Auth Proxy:
```bash
cloud-sql-proxy <sql_connection_name>   # usa el output sql_connection_name
```

Para exportar primero desde Aiven: `pg_dump "$AIVEN_DATABASE_URL" -Fc -f ppthr.dump`.

---

## 5. Publicar y desplegar las apps

**En cada release, un solo comando:**

```bash
cd ppthr-backend/infra
./redeploy.sh
```

Hace los 3 pasos en orden: `terraform apply` (infra) → **`prisma migrate deploy`**
contra Cloud SQL (levanta el Auth Proxy solo, lo baja al terminar) → build,
push y deploy de ambas imágenes.

Las migraciones van **antes** de subir las imágenes a propósito: si el código
nuevo llegara primero, se caería contra un schema viejo (una columna o un valor
de enum que todavía no existe). `migrate deploy` solo aplica lo pendiente, así
que es seguro correrlo siempre.

> `./deploy.sh` por separado sigue existiendo si solo quieres re-subir las
> imágenes sin tocar infra ni base.

**Lo que `redeploy.sh` NO hace, a propósito:** los scripts puntuales de datos
(`src/scripts/actualizar-preguntas-*.ts`). Son de una sola vez y corren a mano
(ver abajo).

### Scripts de datos puntuales

Cuando un cambio necesita corregir preguntas ya cargadas (no se puede
re-seedear: el seed borra y recrea, y hay diagnósticos que las referencian):

```bash
cd ppthr-backend/infra
./.bin/cloud-sql-proxy.exe "$(cd terraform && terraform output -raw sql_connection_name)" --port 15432
```

Y en otra terminal, con la clave que está en `terraform/terraform.tfvars`:

```bash
cd ppthr-backend
DATABASE_URL="postgresql://ppthr_app:<db_password>@localhost:15432/ppthr" \
  npx ts-node src/scripts/<script>.ts
```

---

## 6. Dominios y DNS

1. En `terraform.tfvars` pon `domain_frontend = "app.ppthr.cl"` y
   `domain_backend = "api.ppthr.cl"`, luego `terraform apply`.
2. Mira los registros que pide cada mapeo:
   ```bash
   gcloud beta run domain-mappings describe --domain app.ppthr.cl --region southamerica-west1
   ```
3. Crea esos **CNAME** en NIC Chile. El SSL lo emite Google automáticamente
   (gratis) en unos minutos.

---

## 7. Correo propio (contacto@ppthr.cl)

- Activar **Google Workspace Business Starter** del dominio ppthr.cl.
- Generar un **app password** para SMTP y ponerlo en `smtp_pass`.
- `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`, `SMTP_USER=contacto@ppthr.cl`.
- El `CorreosService` ya degrada sin romper si el SMTP falla.

---

## 8. Costos estimados (MVP, tráfico bajo)

Valores mensuales aproximados en **USD** (región Santiago; tipo de cambio
referencial ~$950 CLP/USD). Lo que cambia el costo es **la base de datos**;
todo lo demás (Cloud Run a cero, Artifact, Secret Manager, DNS) suma poco.

**Costo base común (todas las versiones):**

| Servicio | Config | USD/mes |
|---|---|---:|
| Cloud Run (backend + frontend) | escala a cero, bajo tráfico | 0 – 10 |
| Artifact + Secret Manager + DNS + egreso | uso mínimo | 2 – 5 |
| **Subtotal común** | | **~2 – 15** |

### Las 3 versiones de precio de la base de datos

| # | Versión | Config | USD/mes BD | Gestión | Cuándo usar |
|---|---|---|---:|---|---|
| **1** | **VM e2-micro** *(activa)* | Postgres autogestionado, 10 GB HDD, IP privada | **~8 – 13** | **Tú** (backups, parches) | MVP / demos, mínimo gasto |
| **2** | Cloud SQL mínima | `db-f1-micro`, 10 GB HDD, PITR off, 1 zona | ~10 – 14 | Google | Primeros clientes reales |
| **3** | Cloud SQL robusta | `db-g1-small` o SSD + PITR + `REGIONAL` (HA) | ~35 – 90 | Google + alta disponib. | Producción con carga real |

> **Versión 1 (e2-micro) es la que queda configurada** (`db_engine = "vm"`).
> El *free tier* de e2-micro **no** aplica en Santiago (solo EE.UU.), por eso
> igual cuesta ~US$8–13 (VM + disco + IP externa efímera para `apt`). El ahorro
> real frente a la versión 2 es pequeño; la diferencia es **quién administra la
> BD**: en la 1 lo haces tú (más riesgo con datos personales bajo Ley 21.719),
> en la 2/3 lo hace Google.

**Totales de operación (GCP, según versión):**

| Versión BD | Total GCP USD/mes | CLP/mes aprox. |
|---|---:|---:|
| 1 · VM e2-micro | ~10 – 28 | ~9.500 – 27.000 |
| 2 · Cloud SQL mínima | ~13 – 30 | ~12.000 – 28.000 |
| 3 · Cloud SQL robusta | ~40 – 105 | ~38.000 – 100.000 |

**Aparte de GCP:**

| Ítem | Costo | Nota |
|---|---:|---|
| Google Workspace Business Starter | ~US$7 / buzón/mes (~$6.700 CLP) | correo contacto@ppthr.cl |
| Dominio ppthr.cl (NIC Chile) | ~$9.000 – 15.000 CLP / **año** | pago anual |

Los primeros ~2–3 meses quedan cubiertos por el crédito de **US$300** de una
cuenta GCP nueva.

### Cómo cambiar de versión
- **1 → 2/3:** en `terraform.tfvars` pon `db_engine = "cloudsql"` (y para la 3:
  `db_disk_type="PD_SSD"`, `db_pitr=true`, o `db_tier="db-g1-small"` /
  `availability_type="REGIONAL"` en `main.tf`). Luego `terraform apply` y migra
  los datos (paso 4). **Recomendado pasar a la 2 en cuanto haya clientes reales.**
- **Cold starts:** subir `min_instance_count = 1` en Cloud Run evita el arranque
  en frío de 1–3 s, pero suma ~US$15–20/mes por servicio.

---

## 9. Notas de seguridad
- El **state de Terraform contiene secretos** (clave de BD): guárdalo en un
  bucket GCS privado (ver `backend "gcs"` comentado en `main.tf`), no en git.
- `terraform.tfvars` y `*.tfstate` están en `.gitignore`.
- Cada Cloud Run corre con su **service account de mínimo privilegio** (solo el
  backend lee secretos y llega a la BD).
- **Versión 1 (VM):** Postgres escucha solo en la VPC; el firewall no abre 5432
  a internet y el SSH va por IAP. La IP externa de la VM es solo para `apt`.
  Contras: **tú** haces backups (programa `pg_dump` a un bucket) y parches.
- **Versiones 2/3 (Cloud SQL):** backups y parches los hace Google;
  `deletion_protection = true` evita borrados accidentales de la BD.

---

## 10. Palancas para bajar aún más el costo

La infra ya está cerca del piso (sin load balancer, sin Cloud Build —se buildea
local en `deploy.sh`—, BD al mínimo). Lo que queda:

### Vale la pena
| Palanca | Ahorro | Tradeoff |
|---|---|---|
| **Crédito US$300** de cuenta GCP nueva | $0 los primeros ~3 meses | ninguno |
| **Committed Use Discount 1 año** en la VM | ~37% de la VM (~US$3–4/mes) | te comprometes 12 meses (la VM está siempre encendida igual) |
| **Cleanup policy** en Artifact Registry (últimas 2 imágenes) | centavos | ninguno |
| **Bajar logging** (excluir health-checks, retención corta) | evita cobros si crece | menos historial |
| **Budget alert** (aviso al superar un monto) | no ahorra, pero evita sorpresas | ninguno |

### Marginal (casi no mueve la aguja)
- Frontend Cloud Run a `256Mi`: centavos, solo bajo carga (con escala a cero ~$0).
- Quitar la IP externa de la VM ahorraría ~US$3.6/mes, **pero** exige Cloud NAT
  (~US$32/mes) → sale **más caro**. No conviene.

### Cambio estructural más barato (NO recomendado aún)
**Todo en una sola VM** (`e2-small`, ~US$16–20/mes: Postgres + backend +
frontend como contenedores + Caddy para TLS gratis). Elimina Cloud Run.
- A favor: costo plano, no sube con el tráfico.
- En contra: administras TODO (TLS, parches, backups), sin autoescalado y con
  **un único punto de falla**. A muy bajo tráfico ni siquiera es más barato que
  lo actual; solo gana si el tráfico crece.

### NO tocar para ahorrar
- **Spot/Preemptible** en la VM de BD: ~70% más barata, pero Google la puede
  apagar en cualquier momento → **se cae la base de datos**. No, para una BD.
- Bajar más la BD: `e2-micro` ya es el piso.

**Recomendación:** aplicar el crédito de US$300 + CUD de 1 año y un budget alert.
Eso deja el primer año en **~$6.000–15.000 CLP/mes reales** sin agregar riesgo.
